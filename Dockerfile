# Clipwright image. ffmpeg + ffprobe are installed into the image so the render
# pipeline works out of the box.
FROM node:20-bookworm-slim

# ffmpeg (includes ffprobe) for cutting, reframing, and encoding; and a TrueType
# font (DejaVu) used to render the caption strips that are overlaid onto clips.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install dependencies first for better layer caching.
COPY package.json package-lock.json* ./
RUN npm install

# Build the client (dist/) and server (dist-server/).
COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=8787
ENV WORK_DIR=/data/work

# Rendered shorts and uploads live here; mount a volume for persistence.
VOLUME ["/data/work"]

EXPOSE 8787
CMD ["npm", "start"]
