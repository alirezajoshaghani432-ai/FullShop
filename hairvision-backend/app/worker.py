"""Celery worker — distributed generation processing with retry/backoff + DLQ.
Broker/Backend: Redis (prod). In tests the task function is invoked directly,
so pipeline logic is verifiable without a broker."""
from celery import Celery
from celery.utils.log import get_task_logger

from .config import settings
from .db import SessionLocal
from .models import GenerationJob, Upload
from .services.generation_service import GenerationService
from .storage import storage

logger = get_task_logger(__name__)

celery_app = Celery(
    "hairvision",
    broker=settings.redis_url,
    backend=settings.redis_url,
    task_serializer="json",
    accept_content=["json"],
    task_acks_late=True,            # crash-safe: task re-delivered if the worker dies
    worker_prefetch_multiplier=1,
)


def run_generation(job_id: str) -> dict:
    """Synchronous entry point (worker task body / direct test invocation)."""
    db = SessionLocal()
    try:
        job = db.get(GenerationJob, job_id)
        if job is None:
            logger.warning("job %s not found", job_id)
            return {"status": "missing"}
        upload = db.get(Upload, job.upload_id)
        image_bytes = storage().get(upload.storage_key)
        result = GenerationService(db).process(job_id, image_bytes, upload.mime)
        if result == "retry_scheduled":
            raise RuntimeError("provider transient failure — retry scheduled")
        return {"status": result, "job": job_id}
    finally:
        db.close()


@celery_app.task(
    bind=True,
    name="hairvision.process_generation",
    autoretry_for=(Exception,),
    retry_backoff=settings.ai_retry_backoff_seconds,
    retry_backoff_max=600,
    retry_jitter=True,
    max_retries=settings.ai_max_retries,
)
def process_generation(self, job_id: str):  # noqa: ANN001
    return run_generation(job_id)
