# Not Debian's rclone: 1.73.0 is the first version that can use a key that the b2 command-line
# tool creates for a single bucket, because B2 accepts such a key only from version 4 of its API.
FROM rclone/rclone:1.76.1 AS rclone

# The version must match `db` in compose.prod.yaml and compose.dev.yaml ("備份的流程" in
# docs/specs/architecture/backup.md).
FROM postgres:16.16-bookworm AS final
RUN apt-get update && \
    apt-get install --yes --no-install-recommends age ca-certificates && \
    rm -rf /var/lib/apt/lists/*
COPY --from=rclone /usr/local/bin/rclone /usr/local/bin/rclone
ENV TZ=Asia/Taipei
# Read "備份的流程" in docs/specs/architecture/backup.md before raising it.
ENV BACKUP_TIME_LIMIT_SECONDS=300
# These define the rclone remote `backups`, together with the key in .env.backup. Not rclone's
# S3 backend, because B2's S3-compatible API also needs the listAllBucketNames capability. The
# empty RCLONE_CONFIG stops rclone from looking for a config file.
ENV RCLONE_CONFIG=
ENV RCLONE_CONFIG_BACKUPS_TYPE=b2
# The PostgreSQL image sets SIGINT, which bash does not act on while it waits for a command.
STOPSIGNAL SIGTERM
USER postgres
WORKDIR /app
COPY backup.sh restore.sh schedule.sh ./
CMD ["bash", "schedule.sh"]
