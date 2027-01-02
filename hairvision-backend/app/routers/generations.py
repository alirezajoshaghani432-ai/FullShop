"""Generation jobs: upload → create (charge) → status polling → cancel → delete.
Clients can leave and come back — status lives on the backend, never in a socket."""
from fastapi import (APIRouter, Depends, File, Form, HTTPException, Request,
                     UploadFile, status)
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..deps import ensure_ownership, get_current_user
from ..models import GenerationJob, Upload, User, UserActivity, utcnow
from ..ratelimit import enforce
from ..schemas import GenerationIn, GenerationJobOut, UploadOut
from ..services.credit_service import CreditService, InsufficientCredits
from ..services.generation_service import GenerationService, GenerationValidationError
from ..storage import new_key, sha256_hex, storage

router = APIRouter(prefix="/generations", tags=["generations"])


def job_out(job: GenerationJob, user_id: str) -> GenerationJobOut:
    st = storage()
    result_url = st.signed_url(job.result_key, user_id) if job.result_key else None
    return GenerationJobOut(
        id=job.id, status=job.status, hairstyle_id=job.hairstyle_id,
        hair_color_id=job.hair_color_id, result_image_url=result_url,
        credits_spent=job.credits_spent, attempts=job.attempts, error=job.error,
        created_at=job.created_at.isoformat() if job.created_at else "",
        finished_at=job.finished_at.isoformat() if job.finished_at else None,
    )


@router.post("/upload", response_model=UploadOut)
async def upload_photo(
    request: Request,
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    enforce(request, limit=20, class_name="upload")
    data = await file.read()
    if len(data) > settings.max_upload_mb * 1024 * 1024:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "image exceeds size limit")
    if file.content_type not in settings.allowed_image_mime:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "unsupported image format")
    dims = _probe_dimensions(data)
    if dims is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "cannot read image dimensions")
    w, h = dims
    if w < settings.min_image_dimension or h < settings.min_image_dimension:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "image resolution too low")
    st = storage()
    key = new_key("uploads", user.id, file.filename or "photo.jpg")
    st.put(key, data, file.content_type or "image/jpeg")
    upload = Upload(user_id=user.id, storage_key=key, mime=file.content_type,
                    size_bytes=len(data), sha256=sha256_hex(data),
                    expires_at=utcnow() + __import__("datetime").timedelta(days=settings.scan_retention_days))
    db.add(upload)
    db.commit()
    return UploadOut(id=upload.id, storage_key=key,
                     image_url=st.signed_url(key, user.id), mime=upload.mime, size_bytes=upload.size_bytes)


def _probe_dimensions(data: bytes) -> tuple[int, int] | None:
    import struct

    def png(data: bytes) -> tuple[int, int] | None:
        if data[:8] != b"\x89PNG\r\n\x1a\n" or len(data) < 24:
            return None
        w, h = struct.unpack(">II", data[16:24])
        return w, h

    def jpeg(data: bytes) -> tuple[int, int] | None:
        if data[:2] != b"\xff\xd8":
            return None
        i = 2
        while i + 9 < len(data):
            if data[i] != 0xFF:
                i += 1
                continue
            marker = data[i + 1]
            if marker in (0xC0, 0xC1, 0xC2, 0xC3):
                h, w = struct.unpack(">HH", data[i + 5:i + 9])
                return w, h
            if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:
                i += 2
                continue
            seg_len = struct.unpack(">H", data[i + 2:i + 4])[0]
            i += 2 + seg_len
        return None

    return png(data) or jpeg(data)


@router.post("", response_model=GenerationJobOut)
def create_generation(
    body: GenerationIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Consent is mandatory — the backend refuses photo processing without it."""
    if not body.consent_granted:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "explicit consent required to process this photo")
    svc = GenerationService(db)
    upload = db.query(Upload).filter(
        Upload.user_id == user.id, Upload.id.isnot(None)
    ).order_by(Upload.created_at.desc()).first()
    if upload is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "upload a photo first")
    try:
        job, created = svc.create_job(
            user, body.hairstyle_id, upload, body.hair_color_id,
            idempotency_key=body.idempotency_key,
        )
    except GenerationValidationError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(e))
    except InsufficientCredits:
        raise HTTPException(status.HTTP_402_PAYMENT_REQUIRED, "insufficient credits")
    if created:
        db.add(UserActivity(user_id=user.id, event="generation_requested", meta={"job": job.id}))
        job.status = "uploading"     # upload already stored — move straight on
        db.flush()
        svc.mark_queued(job)
        db.commit()
        # hand off to the worker queue (Celery in prod; eager/in-process in tests)
        _enqueue(job.id)
    return job_out(job, user.id)


def _enqueue(job_id: str):
    if settings.env == "test":
        return  # tests invoke the pipeline directly — no broker in the loop
    try:
        from ..worker import process_generation
        process_generation.delay(job_id)
    except Exception:
        # Celery/broker unavailable (dev without redis): the job stays 'queued'
        # and is visible to the client — it can be processed by any worker later.
        pass


@router.get("", response_model=list[GenerationJobOut])
def my_jobs(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (db.query(GenerationJob).filter(GenerationJob.user_id == user.id)
            .order_by(GenerationJob.created_at.desc()).limit(50).all())
    return [job_out(j, user.id) for j in rows]


@router.get("/{job_id}", response_model=GenerationJobOut)
def get_job(job_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    job = db.get(GenerationJob, job_id)
    if job is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "job not found")
    ensure_ownership(user, job.user_id)          # SCENARIO 11 — IDOR guard
    return job_out(job, user.id)


@router.post("/{job_id}/cancel", response_model=GenerationJobOut)
def cancel_job(job_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    job = db.get(GenerationJob, job_id)
    if job is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "job not found")
    ensure_ownership(user, job.user_id)
    cancelled = GenerationService(db).cancel(user, job_id)
    if cancelled is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "job can no longer be cancelled")
    return job_out(cancelled, user.id)


@router.delete("/{job_id}")
def delete_job(job_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    job = db.get(GenerationJob, job_id)
    if job is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "job not found")
    ensure_ownership(user, job.user_id)
    if job.result_key:
        try:
            storage().delete(job.result_key)
        except Exception:
            pass
    job.result_key = None
    job.status = "cancelled"
    db.commit()
    return {"ok": True}
