"""Filesystem-backed stand-in for boto3.client('s3'); the ONLY thing the drill fakes.

Everything else (backup.py / restore.py / archive_contract.py) runs unchanged.
"""
import io
import os
import sys

ROOT = "/fake-s3"


class _Paginator:
    def __init__(self, client):
        self.client = client

    def paginate(self, Bucket, Prefix=""):
        base = os.path.join(ROOT, Bucket)
        keys = []
        for folder, _, names in os.walk(base):
            for name in names:
                key = os.path.relpath(os.path.join(folder, name), base).replace(os.sep, "/")
                if key.startswith(Prefix):
                    keys.append(key)
        yield {"Contents": [{"Key": key} for key in sorted(keys)]}


class FakeS3:
    def _path(self, bucket, key):
        return os.path.join(ROOT, bucket, *key.split("/"))

    def head_bucket(self, Bucket):
        os.makedirs(os.path.join(ROOT, Bucket), exist_ok=True)

    def put_object(self, Bucket, Key, Body, **_):
        path = self._path(Bucket, Key)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as handle:
            handle.write(Body)

    def get_object(self, Bucket, Key):
        with open(self._path(Bucket, Key), "rb") as handle:
            return {"Body": io.BytesIO(handle.read())}

    def delete_object(self, Bucket, Key):
        os.remove(self._path(Bucket, Key))

    def get_paginator(self, name):
        assert name == "list_objects_v2"
        return _Paginator(self)


def main():
    program = sys.argv[1]  # "backup" or "restore"
    sys.path.insert(0, "/opt")
    import boto3
    boto3.client = lambda *args, **kwargs: FakeS3()
    module = __import__(program)
    module.main()


main()
