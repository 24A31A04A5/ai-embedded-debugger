import tempfile
from unittest.mock import MagicMock, patch

import pytest

from app.core.config import Settings
from app.services.storage import (
    LocalStorageService,
    S3StorageService,
    StorageConfigurationError,
    get_storage_service,
)


def test_local_storage_upload_get_delete() -> None:
    with tempfile.TemporaryDirectory() as tmpdir:
        storage = LocalStorageService(base_dir=tmpdir)
        key = "projects/test-proj/files/abc_test.c"
        content = b"#include <stdio.h>\nint main() { return 0; }\n"

        # Upload
        storage.upload_file(key, content, "text/x-c")

        # Get
        retrieved = storage.get_file(key)
        assert retrieved == content

        # Delete
        storage.delete_file(key)
        with pytest.raises(FileNotFoundError):
            storage.get_file(key)


def test_local_storage_path_traversal_prevention() -> None:
    with tempfile.TemporaryDirectory() as tmpdir:
        storage = LocalStorageService(base_dir=tmpdir)
        with pytest.raises(ValueError, match="Invalid storage key path traversal"):
            storage.upload_file("../../../etc/passwd", b"bad", "text/plain")


def test_s3_storage_upload_get_delete() -> None:
    with patch("boto3.client") as mock_boto_client:
        mock_s3 = MagicMock()
        mock_boto_client.return_value = mock_s3
        mock_s3.get_object.return_value = {
            "Body": MagicMock(read=MagicMock(return_value=b"test s3 data"))
        }
        mock_s3.generate_presigned_url.return_value = "https://s3.example.com/presigned"

        s3_service = S3StorageService()
        s3_service.upload_file("key1", b"test s3 data", "text/plain")
        mock_s3.put_object.assert_called_once_with(
            Bucket=s3_service.bucket_name,
            Key="key1",
            Body=b"test s3 data",
            ContentType="text/plain",
        )

        data = s3_service.get_file("key1")
        assert data == b"test s3 data"

        url = s3_service.get_download_url("key1")
        assert url == "https://s3.example.com/presigned"

        s3_service.delete_file("key1")
        mock_s3.delete_object.assert_called_once_with(
            Bucket=s3_service.bucket_name,
            Key="key1",
        )


@pytest.mark.parametrize(
    ("access_key", "secret_key", "bucket"),
    [
        ("", "secret", "my-bucket"),
        ("access", "", "my-bucket"),
        ("access", "secret", ""),
        ("   ", "secret", "my-bucket"),
    ],
)
def test_s3_storage_missing_credentials_does_not_fail_open_to_local(
    access_key: str,
    secret_key: str,
    bucket: str,
) -> None:
    s3_bad_settings = Settings(
        _env_file=None,  # type: ignore[call-arg]
        database_url="postgresql+psycopg://test:test@localhost/test",
        storage_backend="s3",
        s3_access_key_id=access_key,
        s3_secret_access_key=secret_key,
        s3_bucket_name=bucket,
    )
    with patch("app.services.storage.get_settings", return_value=s3_bad_settings):
        with pytest.raises(StorageConfigurationError):
            get_storage_service()


def test_storage_factory_honors_explicit_local_and_valid_s3() -> None:
    local_settings = Settings(
        _env_file=None,  # type: ignore[call-arg]
        database_url="postgresql+psycopg://test:test@localhost/test",
        storage_backend="local",
    )
    with patch("app.services.storage.get_settings", return_value=local_settings):
        assert isinstance(get_storage_service(), LocalStorageService)

    s3_ok_settings = Settings(
        _env_file=None,  # type: ignore[call-arg]
        database_url="postgresql+psycopg://test:test@localhost/test",
        storage_backend="s3",
        s3_access_key_id="minioadmin",
        s3_secret_access_key="miniosecret",
        s3_bucket_name="embediq-bucket",
    )
    with (
        patch("app.services.storage.get_settings", return_value=s3_ok_settings),
        patch("boto3.client"),
    ):
        assert isinstance(get_storage_service(), S3StorageService)


def test_s3_client_uses_path_style_sigv4_for_neon_object_storage() -> None:
    """Neon Object Storage requires path-style addressing and SigV4; presigning is local."""
    neon_settings = Settings(
        _env_file=None,  # type: ignore[call-arg]
        database_url="postgresql+psycopg://test:test@localhost/test",
        storage_backend="s3",
        s3_endpoint_url="https://br-example-123456.storage.c-1.ap-southeast-1.aws.neon.tech",
        s3_access_key_id="nak_test_dummy",
        s3_secret_access_key="nsk_test_dummy",
        s3_bucket_name="embediq-files",
        s3_region="ap-southeast-1",
    )
    assert neon_settings.s3_addressing_style == "path"
    with patch("app.services.storage.get_settings", return_value=neon_settings):
        service = S3StorageService()

    config = service.s3_client.meta.config
    assert config.signature_version == "s3v4"
    assert config.s3 == {"addressing_style": "path"}
    url = service.get_download_url("projects/p1/files/f1_main.ino", expires_in=60)
    assert url is not None
    assert url.startswith(
        "https://br-example-123456.storage.c-1.ap-southeast-1.aws.neon.tech/"
        "embediq-files/projects/p1/files/f1_main.ino?"
    )
    assert "X-Amz-Algorithm=AWS4-HMAC-SHA256" in url
