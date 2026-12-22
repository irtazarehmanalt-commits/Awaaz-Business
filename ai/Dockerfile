FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY main.py .
ENV MODELS_DIR=/models HF_HOME=/models/.cache
RUN useradd -m app && mkdir /models && chown app /models
USER app
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
