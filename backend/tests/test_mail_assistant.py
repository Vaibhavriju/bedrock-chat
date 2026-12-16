import base64
import json
from concurrent.futures import ThreadPoolExecutor
from email import policy
from email.parser import BytesParser
from threading import Lock
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import pytest
from botocore.exceptions import ClientError
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from app import mail_assistant as mail
from app.dependencies import get_current_user
from app.routes.mail_assistant import router
from app.user import User


class MemoryTable:
    def __init__(self):
        self.items = {}
        self.lock = Lock()

    def put_item(self, Item, ConditionExpression=None):
        with self.lock:
            if ConditionExpression and Item["pk"] in self.items:
                raise ClientError(
                    {"Error": {"Code": "ConditionalCheckFailedException"}}, "PutItem"
                )
            self.items[Item["pk"]] = Item

    def get_item(self, Key, **kwargs):
        return {"Item": self.items.get(Key["pk"])}

    def delete_item(self, Key, **kwargs):
        with self.lock:
            return {"Attributes": self.items.pop(Key["pk"], None)}


@pytest.fixture
def workspace(monkeypatch):
    app = FastAPI()
    app.include_router(router)
    user = User(id="first-user", email="first@example.com", name="First", groups=[])
    state = MemoryTable()
    monkeypatch.setenv("MAIL_ASSISTANT_TABLE", "test")
    monkeypatch.setenv("MAIL_ASSISTANT_SECRET", "test")
    monkeypatch.setattr(mail, "table", lambda: state)
    monkeypatch.setattr(
        mail,
        "settings",
        lambda: {
            "workspaceDomain": "example.com",
            "clientId": "google-client",
            "redirectUri": "https://portal.example.com/assistant",
        },
    )
    app.dependency_overrides[get_current_user] = lambda: user
    with TestClient(app) as client:
        yield client, user, state


def test_oauth_state_is_bound_to_employee_and_single_use(workspace, monkeypatch):
    client, user, state = workspace
    url = client.post("/mail-assistant/connect").json()["url"]

    query = parse_qs(urlsplit(url).query)
    params = {"state": query["state"][0], "code": "test-code"}
    assert query["code_challenge_method"] == ["S256"]

    monkeypatch.setattr(
        mail,
        "oauth_token",
        lambda **kwargs: {
            "scope": " ".join(mail.SCOPES),
            "refresh_token": "first-refresh",
            "access_token": "first-access",
        },
    )
    monkeypatch.setattr(
        mail, "gmail", lambda *args: {"emailAddress": "first@example.com"}
    )
    user.id = "second-user"
    user.email = "second@example.com"
    assert (
        client.post("/mail-assistant/connect/complete", json=params).status_code == 400
    )
    user.id = "first-user"
    user.email = "first@example.com"
    assert (
        client.post("/mail-assistant/connect/complete", json=params).status_code == 200
    )
    assert (
        client.post("/mail-assistant/connect/complete", json=params).status_code == 400
    )
    assert state.items["connection#first-user"]["email"] == "first@example.com"


def fixture_message():
    return {
        "id": "gmail_anchor",
        "payload": {
            "headers": [
                {"name": "Message-ID", "value": "<original@example.com>"},
                {"name": "From", "value": "Client <client@example.com>"},
                {"name": "Reply-To", "value": "support@example.com"},
                {"name": "Subject", "value": "Settlement ETA"},
            ]
        },
    }


def prepare_send(workspace, monkeypatch, provider):
    client, user, state = workspace
    state.put_item(
        {
            "pk": f"connection#{user.id}",
            "email": user.email,
            "refreshToken": "my-refresh",
        }
    )
    monkeypatch.setattr(
        mail, "oauth_token", lambda **kwargs: {"access_token": "my-access"}
    )

    def gmail(token, path, **kwargs):
        assert token == "my-access"
        if path == "threads/thread":
            return {"messages": [fixture_message()]}
        assert path == "messages/send"
        return provider(kwargs["json"])

    monkeypatch.setattr(mail, "gmail", gmail)
    return client, {
        "requestId": str(uuid4()),
        "threadId": "thread",
        "anchorId": "gmail_anchor",
        "to": "support@example.com",
        "subject": "Re: Settlement ETA",
        "body": "Can you confirm the ETA?",
    }


def test_concurrent_send_uses_reviewed_body_and_delivers_once(workspace, monkeypatch):
    sent = []
    client, payload = prepare_send(
        workspace,
        monkeypatch,
        lambda data: (sent.append(data) or {"id": "sent", "threadId": "thread"}),
    )
    with ThreadPoolExecutor(max_workers=10) as pool:
        statuses = list(
            pool.map(
                lambda _: client.post("/mail-assistant/send", json=payload).status_code,
                range(20),
            )
        )
    assert statuses.count(200) == 1
    assert statuses.count(409) == 19
    assert len(sent) == 1
    assert sent[0]["threadId"] == "thread"
    mime = BytesParser(policy=policy.default).parsebytes(
        base64.urlsafe_b64decode(sent[0]["raw"])
    )
    assert str(mime["From"]) == "first@example.com"
    assert str(mime["To"]) == payload["to"]
    assert str(mime["In-Reply-To"]) == "<original@example.com>"
    assert mime.get_content().strip() == payload["body"]


def test_unknown_delivery_does_not_retry(workspace, monkeypatch):
    def timeout(data):
        raise HTTPException(502, "Gmail did not confirm delivery.")

    client, payload = prepare_send(workspace, monkeypatch, timeout)
    assert client.post("/mail-assistant/send", json=payload).status_code == 502
    assert client.post("/mail-assistant/send", json=payload).status_code == 409


def test_stale_reply_does_not_send(workspace, monkeypatch):
    def unexpected(data):
        pytest.fail("Gmail send was called for a stale reply")

    client, payload = prepare_send(workspace, monkeypatch, unexpected)
    payload["anchorId"] = "stale"
    assert client.post("/mail-assistant/send", json=payload).status_code == 409


def test_html_only_email_is_rendered_as_inert_text():
    payload = {
        "mimeType": "text/html",
        "body": {
            "data": base64.urlsafe_b64encode(
                b"<p>Hi, please reply.</p><script>ignored</script>"
            ).decode()
        },
    }
    assert mail.body_text(payload) == "Hi, please reply."


def test_bedrock_draft_uses_thread_as_source_data(workspace, monkeypatch):
    client, _ = prepare_send(
        workspace, monkeypatch, lambda _: pytest.fail("Draft called Gmail send")
    )
    monkeypatch.setattr(
        mail,
        "settings",
        lambda: {
            "workspaceDomain": "example.com",
            "modelId": "test-inference-profile",
        },
    )

    class Bedrock:
        def converse(self, **kwargs):
            assert kwargs["modelId"] == "test-inference-profile"
            assert "toolConfig" not in kwargs
            source = json.loads(kwargs["messages"][0]["content"][0]["text"])
            assert source["instruction"] == "Ask for the confirmed ETA."
            assert source["email_messages"][0]["subject"] == "Settlement ETA"
            return {
                "output": {
                    "message": {
                        "content": [{"text": "Please confirm the settlement ETA."}]
                    }
                },
                "stopReason": "end_turn",
            }

    monkeypatch.setattr(mail.boto3, "client", lambda *args, **kwargs: Bedrock())
    result = client.post(
        "/mail-assistant/draft",
        json={
            "threadId": "thread",
            "instruction": "Ask for the confirmed ETA.",
        },
    )
    assert result.status_code == 200
    assert result.json()["text"] == "Please confirm the settlement ETA."
