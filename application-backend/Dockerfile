ARG PYTHON_VERSION=3.12
FROM python:${PYTHON_VERSION}-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY application-backend/requirements.lock application-backend/requirements.lock
COPY application-backend/requirements-lexicon.lock application-backend/requirements-lexicon.lock
COPY application-backend/requirements-popup.lock application-backend/requirements-popup.lock
COPY application-backend/requirements-popup-translation.lock application-backend/requirements-popup-translation.lock
RUN pip install --no-cache-dir \
    -r application-backend/requirements.lock \
    -r application-backend/requirements-lexicon.lock \
    -r application-backend/requirements-popup.lock \
    -r application-backend/requirements-popup-translation.lock \
    "PyJWT[crypto]"
COPY application-backend/src application-backend/src
COPY application-backend/schema application-backend/schema
COPY contracts contracts
COPY shared shared
COPY docs/CT-02-INTEGRATION-GUIDE.md docs/CT-02-INTEGRATION-GUIDE.md
COPY tools/integration tools/integration
RUN mkdir -p /tmp/appdata \
    && python -B tools/integration/prepare_lexicon.py --download --directory /tmp/appdata/lexicon \
    && python -B tools/integration/prepare_popup_examples.py --download --directory /tmp/appdata/popup-examples \
    && python -B tools/integration/prepare_popup_translation.py --download --directory /tmp/appdata/popup-translation \
    && rm -rf /tmp/appdata/lexicon/sources /tmp/appdata/popup-examples/downloads /tmp/appdata/popup-translation/downloads \
    && useradd --system --uid 10001 app && chown -R app /tmp/appdata
USER app
ENV PYTHONPATH=/app/application-backend/src \
    APP_ENV=cloud DEPLOYMENT_MODE=cloud APP_HOST=0.0.0.0 APP_PORT=8081 \
    APP_DATA_DIR=/tmp/appdata PERSISTENCE_ENABLED=1 LOCAL_AUTH_ENABLED=1
EXPOSE 8081
CMD ["python", "-m", "lingualive_api"]