FROM python:3.12-slim@sha256:191083cdf6c7bda8c76158983163ead5d5cf7b77cf3033e805bb0f5296f51b4b

ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
RUN python -m pip install --no-cache-dir sherpa-onnx==1.13.8 numpy==2.4.4
WORKDIR /app
COPY --from=interview_models /kokoro-int8-multi-lang-v1_1 /models/kokoro-int8-multi-lang-v1_1
COPY --from=interview_models /sensevoice /models/sensevoice
COPY server.py .
USER 65532:65532
EXPOSE 8078
CMD ["python", "server.py"]
