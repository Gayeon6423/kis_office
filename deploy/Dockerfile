FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

RUN apt-get update \
    && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Hermes 에이전트 CLI는 앱 의존성과 충돌하지 않도록 별도 가상환경에 설치한다.
RUN python -m venv /opt/hermes \
    && /opt/hermes/bin/pip install "hermes-agent==0.19.0" \
    && ln -s /opt/hermes/bin/hermes /usr/local/bin/hermes

RUN useradd --create-home --shell /bin/sh app
WORKDIR /app

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY --chown=app:app . .
RUN chmod +x deploy/start.sh && mkdir -p /data && chown -R app:app /app /data

USER app
ENV HOME=/home/app \
    HERMES_HOME=/home/app/.hermes \
    KIS_OFFICE_HOST=0.0.0.0 \
    KIS_WORK_DIR=/data/work_records \
    KIS_AI_CONCURRENCY=2

EXPOSE 10000
CMD ["/app/deploy/start.sh"]
