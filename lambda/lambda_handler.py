import json
import os
import shutil
import subprocess
import urllib.parse
from pathlib import Path

import boto3
import pymysql

s3 = boto3.client("s3")
secrets = boto3.client("secretsmanager")


def database_credentials():
    secret_arn = os.environ.get("DB_SECRET_ARN")
    if not secret_arn:
        return {
            "user": os.environ["DB_USER"],
            "password": os.environ["DB_PASSWORD"],
        }

    secret = secrets.get_secret_value(SecretId=secret_arn)
    if "SecretString" not in secret:
        raise ValueError("Database secret must contain SecretString JSON")
    values = json.loads(secret["SecretString"])
    username = values.get("username") or values.get("user")
    password = values.get("password")
    if not username or not password:
        raise ValueError("Database secret must contain username/user and password")
    return {"user": username, "password": password}


def update_status(lesson_id, status, duration=None):
    host = os.environ.get("DB_HOST")
    if not host:
        raise ValueError("DB_HOST is required to persist video processing status")
    credentials = database_credentials()
    connection = pymysql.connect(
        host=host,
        port=int(os.environ.get("DB_PORT", "3306")),
        user=credentials["user"],
        password=credentials["password"],
        database=os.environ["DB_NAME"],
        cursorclass=pymysql.cursors.DictCursor,
    )
    try:
        with connection.cursor() as cursor:
            if duration is None:
                cursor.execute(
                    "UPDATE lesson_videos SET status=%s, updated_at=CURRENT_TIMESTAMP WHERE lesson_id=%s",
                    (status, lesson_id),
                )
            else:
                cursor.execute(
                    "UPDATE lesson_videos SET status=%s,duration=%s,updated_at=CURRENT_TIMESTAMP WHERE lesson_id=%s",
                    (status, duration, lesson_id),
                )
        connection.commit()
    finally:
        connection.close()


def run(command):
    subprocess.run(command, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)


def handler(event, context):
    for record in event["Records"]:
        bucket = record["s3"]["bucket"]["name"]
        key = urllib.parse.unquote_plus(record["s3"]["object"]["key"])
        parts = key.split("/")
        if len(parts) < 3 or parts[0] != "incoming":
            continue

        lesson_id = parts[1]
        update_status(lesson_id, "processing")
        work = Path("/tmp") / f"codify-{lesson_id}-{context.aws_request_id}"
        work.mkdir(parents=True, exist_ok=True)
        input_file = work / "input.mp4"

        try:
            s3.download_file(bucket, key, str(input_file))
            probe = subprocess.run(
                ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", str(input_file)],
                check=True,
                stdout=subprocess.PIPE,
                text=True,
            )
            streams = json.loads(probe.stdout)["streams"]
            source_height = int(streams[0]["height"])
            source_width = int(streams[0]["width"])
            duration_probe = subprocess.run(
                ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", str(input_file)],
                check=True,
                stdout=subprocess.PIPE,
                text=True,
            )
            duration_seconds = max(1, round(float(duration_probe.stdout.strip())))

            renditions = [
                (height, bandwidth)
                for height, bandwidth in [(360, 800), (720, 2800), (1080, 5000)]
                if height <= source_height
            ]
            if not renditions:
                output_height = max(144, source_height // 2 * 2)
                renditions = [(output_height, max(300, output_height * 2))]

            master = work / "master.m3u8"
            master.write_text("#EXTM3U\n#EXT-X-VERSION:3\n", encoding="utf-8")

            for height, bandwidth in renditions:
                folder = work / f"{height}p"
                folder.mkdir()
                run([
                    "ffmpeg", "-y", "-i", str(input_file),
                    "-vf", f"scale=-2:{height}",
                    "-c:v", "libx264", "-preset", "veryfast",
                    "-b:v", str(bandwidth) + "k", "-c:a", "aac", "-b:a", "128k",
                    "-hls_time", "6", "-hls_playlist_type", "vod",
                    "-hls_segment_filename", str(folder / "segment_%03d.ts"),
                    str(folder / "index.m3u8"),
                ])
                width = max(2, round(source_width * height / source_height / 2) * 2)
                with master.open("a", encoding="utf-8") as file:
                    file.write(f'#EXT-X-STREAM-INF:BANDWIDTH={bandwidth * 1000},RESOLUTION={width}x{height}\n')
                    file.write(f"{height}p/index.m3u8\n")

            processed_bucket = os.environ["PROCESSED_BUCKET"]
            prefix = f"lessons/{lesson_id}"
            for file in work.rglob("*"):
                if file.is_file():
                    relative = file.relative_to(work).as_posix()
                    s3.upload_file(str(file), processed_bucket, f"{prefix}/{relative}", ExtraArgs={"ContentType": "application/vnd.apple.mpegurl" if relative.endswith(".m3u8") else "video/mp2t"})

            update_status(lesson_id, "ready", duration_seconds)
        except Exception as error:
            print(str(error))
            update_status(lesson_id, "failed")
            raise
        finally:
            shutil.rmtree(work, ignore_errors=True)

    return {"statusCode": 200, "body": json.dumps({"processed": True})}
