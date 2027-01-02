"""Creative workspace — projects, folders and assets (Master Prompt §5).
Server-first design: assets reference generation jobs / uploads owned by the user,
so the client can never inject arbitrary storage keys."""
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func as sa_func, or_, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import ensure_ownership, get_current_user
from ..models import GenerationJob, Project, ProjectAsset, ProjectFolder, Upload, User, utcnow

router = APIRouter(tags=["projects"])


def _project_or_404(db: Session, user: User, project_id: str, allow_deleted=False) -> Project:
    p = db.get(Project, project_id)
    if p is None or (p.deleted_at is not None and not allow_deleted):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "project not found")
    ensure_ownership(user, p.user_id)
    return p


def _folder_or_404(db: Session, user: User, folder_id: str) -> ProjectFolder:
    f = db.get(ProjectFolder, folder_id)
    if f is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "folder not found")
    ensure_ownership(user, f.user_id)
    return f


def _project_out(p: Project, asset_count: int | None = None) -> dict:
    d = {
        "id": p.id, "name": p.name, "folder_id": p.folder_id,
        "cover_image_key": p.cover_image_key, "created_at": p.created_at.isoformat(),
        "updated_at": p.updated_at.isoformat(), "deleted": p.deleted_at is not None,
    }
    if asset_count is not None:
        d["asset_count"] = asset_count
    return d


@router.post("/folders", status_code=201)
def create_folder(body: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    name = (body.get("name") or "").strip()
    if not name or len(name) > 120:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "folder name required (<=120 chars)")
    f = ProjectFolder(user_id=user.id, name=name)
    db.add(f)
    db.commit()
    return {"id": f.id, "name": f.name, "created_at": f.created_at.isoformat()}


@router.get("/folders")
def list_folders(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.execute(
        select(ProjectFolder).where(ProjectFolder.user_id == user.id).order_by(ProjectFolder.name)
    ).scalars().all()
    counts = dict(db.execute(
        select(Project.folder_id, sa_func.count(Project.id))
        .where(Project.user_id == user.id, Project.deleted_at.is_(None))
        .group_by(Project.folder_id)
    ).all())
    return [{"id": f.id, "name": f.name, "project_count": counts.get(f.id, 0),
             "created_at": f.created_at.isoformat()} for f in rows]


@router.patch("/folders/{folder_id}")
def rename_folder(folder_id: str, body: dict, user: User = Depends(get_current_user),
                  db: Session = Depends(get_db)):
    f = _folder_or_404(db, user, folder_id)
    name = (body.get("name") or "").strip()
    if not name:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "name required")
    f.name = name
    db.commit()
    return {"id": f.id, "name": f.name}


@router.delete("/folders/{folder_id}", status_code=204)
def delete_folder(folder_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Deleting a folder moves its projects to the workspace root (never deletes projects)."""
    f = _folder_or_404(db, user, folder_id)
    db.execute(select(Project).where(Project.folder_id == f.id))  # load for FK clarity
    db.query(Project).filter(Project.folder_id == f.id).update({"folder_id": None})
    db.delete(f)
    db.commit()
    return None


@router.post("/projects", status_code=201)
def create_project(body: dict, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    name = (body.get("name") or "").strip()
    if not name or len(name) > 160:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "project name required (<=160 chars)")
    folder_id = body.get("folder_id")
    if folder_id:
        _folder_or_404(db, user, folder_id)
    p = Project(user_id=user.id, name=name, folder_id=folder_id)
    db.add(p)
    db.commit()
    return _project_out(p, asset_count=0)


@router.get("/projects")
def list_projects(folder: str | None = None, q: str | None = None,
                  sort: str = "updated", include_deleted: bool = False,
                  page: int = 1, limit: int = 24,
                  user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    stmt = select(Project).where(Project.user_id == user.id)
    if not include_deleted:
        stmt = stmt.where(Project.deleted_at.is_(None))
    if folder == "root":
        stmt = stmt.where(Project.folder_id.is_(None))
    elif folder:
        stmt = stmt.where(Project.folder_id == folder)
    if q:
        stmt = stmt.where(Project.name.ilike(f"%{q}%"))
    order = {"updated": Project.updated_at.desc(), "name": Project.name.asc(),
             "created": Project.created_at.desc()}.get(sort, Project.updated_at.desc())
    total = db.execute(select(sa_func.count()).select_from(stmt.subquery())).scalar()
    rows = db.execute(stmt.order_by(order).offset((page - 1) * limit).limit(limit)).scalars().all()
    counts = dict(db.execute(
        select(ProjectAsset.project_id, sa_func.count(ProjectAsset.id))
        .where(ProjectAsset.project_id.in_([p.id for p in rows] or [""]))
        .group_by(ProjectAsset.project_id)).all())
    return {"items": [_project_out(p, counts.get(p.id, 0)) for p in rows],
            "page": page, "pages": max(1, -(-total // limit)), "total": total}


@router.get("/projects/{project_id}")
def get_project(project_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    p = _project_or_404(db, user, project_id, allow_deleted=True)
    assets = db.execute(select(ProjectAsset).where(ProjectAsset.project_id == p.id)
                        .order_by(ProjectAsset.created_at.desc())).scalars().all()
    return {**_project_out(p), "assets": [{
        "id": a.id, "kind": a.kind, "image_key": a.image_key, "job_id": a.job_id,
        "hairstyle_id": a.hairstyle_id, "meta": a.meta or {},
        "created_at": a.created_at.isoformat(),
    } for a in assets]}


@router.patch("/projects/{project_id}")
def update_project(project_id: str, body: dict, user: User = Depends(get_current_user),
                   db: Session = Depends(get_db)):
    p = _project_or_404(db, user, project_id, allow_deleted=True)
    if "name" in body:
        name = (body.get("name") or "").strip()
        if not name:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "name cannot be empty")
        p.name = name
    if "folder_id" in body:
        fid = body.get("folder_id")
        if fid:
            _folder_or_404(db, user, fid)
        p.folder_id = fid
    if "cover_image_key" in body:
        p.cover_image_key = body.get("cover_image_key")
    db.commit()
    return _project_out(p)


@router.post("/projects/{project_id}/duplicate", status_code=201)
def duplicate_project(project_id: str, user: User = Depends(get_current_user),
                      db: Session = Depends(get_db)):
    """Duplicate copies project metadata + asset rows; storage keys are shared (no byte copy)."""
    src = _project_or_404(db, user, project_id)
    copy = Project(user_id=user.id, name=f"{src.name} (copy)",
                   folder_id=src.folder_id, cover_image_key=src.cover_image_key)
    db.add(copy)
    db.flush()
    for a in db.execute(select(ProjectAsset).where(ProjectAsset.project_id == src.id)
                        .order_by(ProjectAsset.created_at)).scalars():
        db.add(ProjectAsset(project_id=copy.id, kind=a.kind, image_key=a.image_key,
                            job_id=a.job_id, hairstyle_id=a.hairstyle_id, meta=dict(a.meta or {})))
    db.commit()
    return _project_out(copy)


@router.delete("/projects/{project_id}", status_code=204)
def delete_project(project_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    p = _project_or_404(db, user, project_id)
    p.deleted_at = utcnow()   # soft delete — restorable, storage untouched
    db.commit()
    return None


@router.post("/projects/{project_id}/restore")
def restore_project(project_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    p = _project_or_404(db, user, project_id, allow_deleted=True)
    p.deleted_at = None
    db.commit()
    return _project_out(p)


@router.post("/projects/{project_id}/assets", status_code=201)
def add_asset(project_id: str, body: dict, user: User = Depends(get_current_user),
              db: Session = Depends(get_db)):
    """Attach a generation result (by job_id) or an original upload (by upload_id) to a project.
    Keys are resolved server-side from rows the user owns — never accepted from the client."""
    p = _project_or_404(db, user, project_id)
    kind = body.get("kind")
    if kind not in ("original", "result", "variation"):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "kind must be original|result|variation")

    image_key = job_id = hairstyle_id = None
    meta: dict = {}
    if kind == "original":
        upload = db.get(Upload, body.get("upload_id") or "")
        if upload is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "upload not found")
        ensure_ownership(user, upload.user_id)
        image_key = upload.storage_key
    else:
        job = db.get(GenerationJob, body.get("job_id") or "")
        if job is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "generation job not found")
        ensure_ownership(user, job.user_id)
        if job.status != "completed":
            raise HTTPException(status.HTTP_409_CONFLICT, "job not completed yet")
        image_key, job_id = job.result_key, job.id
        hairstyle_id = job.hairstyle_id
        meta = {"status": job.status}

    asset = ProjectAsset(project_id=p.id, kind=kind, image_key=image_key,
                         job_id=job_id, hairstyle_id=hairstyle_id, meta=meta)
    db.add(asset)
    if p.cover_image_key is None and image_key:
        p.cover_image_key = image_key
    db.commit()
    return {"id": asset.id, "kind": asset.kind, "image_key": asset.image_key,
            "job_id": asset.job_id, "created_at": asset.created_at.isoformat()}


@router.delete("/projects/{project_id}/assets/{asset_id}", status_code=204)
def delete_asset(project_id: str, asset_id: str, user: User = Depends(get_current_user),
                 db: Session = Depends(get_db)):
    p = _project_or_404(db, user, project_id)
    a = db.get(ProjectAsset, asset_id)
    if a is None or a.project_id != p.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "asset not found")
    db.delete(a)
    db.commit()
    return None
