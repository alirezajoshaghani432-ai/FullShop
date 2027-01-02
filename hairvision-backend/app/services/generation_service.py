"""Generation pipeline (Master Prompt 04 §15) — the authoritative job state machine.

pending → uploading → queued → processing → completed
                                   ↘ failed (refund + dead-letter) / cancelled

Duplicate protection: unique idempotency_key per job. Retries of the same logical
request reuse the existing job and never charge twice. Provider failures are
retried with exponential backoff by the worker; after max retries the job fails,
credits refund, and a FailedJob (dead-letter) row is written — nothing is lost.
"""
from datetime import timedelta

from sqlalchemy.orm import Session

from ..config import settings
from ..models import FailedJob, GenerationJob, Hairstyle, Upload, User, utcnow
from .ai_provider import ProviderError, get_provider, get_provider_chain, provider_by_name
from .credit_service import CreditService, InsufficientCredits


class GenerationValidationError(Exception):
    pass


class GenerationService:
    def __init__(self, db: Session):
        self.db = db

    def create_job(
        self,
        user: User,
        hairstyle_id: str,
        upload: Upload,
        hair_color_id: str | None = None,
        idempotency_key: str | None = None,
        cost: int | None = None,
    ) -> tuple[GenerationJob, bool]:
        """Validates + charges + creates the job. Returns (job, created_flag).
        An existing job with the same idempotency key is returned untouched."""
        if idempotency_key:
            existing = self.db.query(GenerationJob).filter(
                GenerationJob.idempotency_key == idempotency_key,
                GenerationJob.user_id == user.id,
            ).one_or_none()
            if existing is not None:
                return existing, False

        style = self.db.get(Hairstyle, hairstyle_id)
        if style is None or style.deleted_at is not None or not style.enabled:
            raise GenerationValidationError("hairstyle unavailable")
        if upload.user_id != user.id:
            raise GenerationValidationError("upload does not belong to user")
        if style.premium_only and user.plan == "free":
            raise GenerationValidationError("premium hairstyle requires a pro plan")

        credits = CreditService(self.db)
        job = GenerationJob(
            user_id=user.id,
            hairstyle_id=hairstyle_id,
            hair_color_id=hair_color_id,
            upload_id=upload.id,
            status="pending",
            idempotency_key=idempotency_key,
            credits_reserved=settings.generation_cost_credits if cost is None else cost,
        )
        self.db.add(job)
        self.db.flush()

        try:
            credits.charge_for_job(user, job, cost=job.credits_reserved, idempotency_key=idempotency_key)
        except InsufficientCredits:
            self.db.rollback()
            raise
        return job, True

    def mark_uploading(self, job: GenerationJob) -> None:
        job.status = "uploading"

    def mark_queued(self, job: GenerationJob) -> None:
        job.status = "queued"

    def process(self, job_id: str, image_bytes: bytes, mime: str) -> str:
        """Worker-side processing with provider retry/backoff.
        Returns the final status. Never silently loses a job."""
        job = self.db.get(GenerationJob, job_id)
        if job is None or job.status in ("completed", "cancelled"):
            return job.status if job else "unknown"
        user = self.db.get(User, job.user_id)
        credits = CreditService(self.db)
        chain = get_provider_chain(self.db, fallback_factory=get_provider)
        # Resume with the provider that owns an existing reference; otherwise try the chain in order.
        provider = (provider_by_name(self.db, job.provider_name, fallback_factory=get_provider)
                    if job.provider_name else None)
        if provider is None:
            provider, job.provider_name = chain[0][1], chain[0][0]

        job.status = "processing"
        job.started_at = utcnow()
        self.db.commit()

        attempts = 0
        max_retries = settings.ai_max_retries
        while True:
            try:
                attempts += 1
                job.attempts = attempts
                if job.provider_ref is None:
                    job.provider_ref = provider.submit(job, image_bytes, mime)
                    self.db.commit()
                status, result_url = provider.poll(job.provider_ref)
                if status == "succeeded" and result_url:
                    job.result_key = result_url  # pipeline stores bytes via storage layer
                    job.status = "completed"
                    job.finished_at = utcnow()
                    self.db.commit()
                    self.db.add(_notify(user.id, job))
                    self.db.commit()
                    return "completed"
                if status == "failed":
                    raise ProviderError("provider reported job failure")
                self.db.commit()
                return "processing"  # still in-flight — worker reschedules polling
            except ProviderError as e:
                self.db.rollback()
                job = self.db.get(GenerationJob, job_id)
                job.attempts = attempts
                # Fallback routing: if this provider never accepted the job, try the next one.
                if job.provider_ref is None:
                    idx = next((i for i, (nm, _) in enumerate(chain) if nm == job.provider_name), 0)
                    if idx + 1 < len(chain):
                        job.provider_name = chain[idx + 1][0]
                        self.db.commit()
                        continue
                if attempts >= max_retries:
                    job.status = "failed"
                    job.error = str(e)
                    job.finished_at = utcnow()
                    credits.refund_job(user, job)
                    self.db.add(FailedJob(job_id=job.id, error=str(e), attempts=attempts))
                    self.db.commit()
                    return "failed"
                # exponential backoff handled by the worker (celery retry); persist state
                self.db.commit()
                return "retry_scheduled"

    def cancel(self, user: User, job_id: str) -> GenerationJob | None:
        job = self.db.get(GenerationJob, job_id)
        if job is None or job.user_id != user.id:
            return None
        if job.status in ("completed", "failed", "cancelled"):
            return None
        job.status = "cancelled"
        job.finished_at = utcnow()
        CreditService(self.db).refund_job(user, job)
        self.db.commit()
        return job


def _notify(user_id: str, job: GenerationJob):
    from ..models import Notification
    ok = job.status == "completed"
    return Notification(
        user_id=user_id, kind="generation",
        title={"en": "Your new look is ready" if ok else "Generation failed",
               "fa": "مدل جدید آماده است" if ok else "پردازش ناموفق بود"},
        body={"en": f"Job {job.id}", "fa": f"پردازش {job.id}"},
    )
