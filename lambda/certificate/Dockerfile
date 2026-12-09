FROM node:20-bookworm-slim AS font-assets
RUN apt-get update && apt-get install -y --no-install-recommends fonts-noto-core \
  && rm -rf /var/lib/apt/lists/*

FROM public.ecr.aws/lambda/nodejs:20

COPY --from=font-assets /usr/share/fonts/truetype/noto/NotoSansArabic-Regular.ttf /opt/fonts/NotoSansArabic-Regular.ttf
COPY package.json ${LAMBDA_TASK_ROOT}/package.json
COPY package-lock.json ${LAMBDA_TASK_ROOT}/package-lock.json
RUN npm ci --omit=dev
COPY handler.js ${LAMBDA_TASK_ROOT}/
ENV CERTIFICATE_FONT_PATH=/opt/fonts/NotoSansArabic-Regular.ttf

CMD [ "handler.handler" ]
