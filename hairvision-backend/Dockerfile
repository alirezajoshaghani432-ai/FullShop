FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1

WORKDIR /srv/hairvision

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY alembic.ini .
COPY alembic ./alembic
COPY app ./app

RUN useradd -m hv && mkdir -p /srv/hairvision/storage && chown -R hv:hv /srv/hairvision
USER hv

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s CMD python -c "import httpx;httpx.get('http://localhost:8000/health',timeout=3)"

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "2"]
