import base64
import hashlib
import html
import os
import secrets
import time
from typing import Annotated
from urllib.parse import urlencode
from uuid import UUID

from botocore.exceptions import ClientError
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, StringConstraints

from app import mail_assistant as mail
from app.dependencies import get_current_user
from app.user import User

router = APIRouter(prefix="/mail-assistant", tags=["mail_assistant"])
CurrentUser = Annotated[User, Depends(get_current_user)]
ThreadId = Annotated[str, StringConstraints(pattern=r"^[a-zA-Z0-9_-]{1,128}$")]


class ConnectRequest(BaseModel):
    state: Annotated[str, StringConstraints(pattern=r"^[a-zA-Z0-9_-]{43}$")]
    code: Annotated[str, StringConstraints(min_length=1, max_length=4096)]


class GenerateRequest(BaseModel):
    threadId: ThreadId | None = None
    instruction: Annotated[
        str, StringConstraints(strip_whitespace=True, max_length=3200)
    ] = ""


class SendRequest(BaseModel):
    requestId: UUID
    threadId: ThreadId | None = None
    anchorId: ThreadId | None = None
    to: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)
    ]
    subject: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)
    ]
    body: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=32000)
    ]


def enabled():
    return bool(
        os.getenv("MAIL_ASSISTANT_TABLE") and os.getenv("MAIL_ASSISTANT_SECRET")
    )


def require_office(user):
    if not enabled():
        raise HTTPException(503, "Gmail is not enabled for this workspace.")
    domain = mail.settings()["workspaceDomain"].casefold()
    if user.email.casefold().rpartition("@")[2] != domain:
        raise HTTPException(403, "Sign in with your BatteryPool work account.")


def connection_key(user):
    return {"pk": f"connection#{user.id}"}


def mailbox(user):
    require_office(user)
    connection = (
        mail.table().get_item(Key=connection_key(user), ConsistentRead=True).get("Item")
    )
    if not connection or connection["email"] != user.email.casefold():
        raise HTTPException(409, "Connect your work Gmail first.")
    token = mail.oauth_token(
        grant_type="refresh_token", refresh_token=connection["refreshToken"]
    )
    return connection["email"], token["access_token"]


@router.get("/status")
def status(user: CurrentUser):
    if not enabled():
        return {"enabled": False, "email": None}
    require_office(user)
    record = (
        mail.table().get_item(Key=connection_key(user), ConsistentRead=True).get("Item")
    )
    return {
        "enabled": True,
        "email": (
            user.email if record and record["email"] == user.email.casefold() else None
        ),
    }


@router.post("/connect")
def start_connection(user: CurrentUser):
    require_office(user)
    config = mail.settings()
    state = secrets.token_urlsafe(32)
    verifier = secrets.token_urlsafe(64)
    mail.table().put_item(
        Item={
            "pk": f"state#{user.id}#{state}",
            "verifier": verifier,
            "expiresAt": int(time.time()) + 600,
        }
    )
    challenge = (
        base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
        .decode()
        .rstrip("=")
    )
    query = urlencode(
        {
            "client_id": config["clientId"],
            "redirect_uri": config["redirectUri"],
            "response_type": "code",
            "scope": " ".join(sorted(mail.SCOPES)),
            "state": state,
            "access_type": "offline",
            "prompt": "consent",
            "login_hint": user.email,
            "hd": config["workspaceDomain"],
            "code_challenge": challenge,
            "code_challenge_method": "S256",
        }
    )
    return {"url": f"https://accounts.google.com/o/oauth2/v2/auth?{query}"}


@router.post("/connect/complete")
def complete_connection(data: ConnectRequest, user: CurrentUser):
    require_office(user)
    saved = (
        mail.table()
        .delete_item(
            Key={"pk": f"state#{user.id}#{data.state}"},
            ReturnValues="ALL_OLD",
        )
        .get("Attributes")
    )
    if not saved or saved["expiresAt"] <= int(time.time()):
        raise HTTPException(400, "This connection request expired. Start again.")
    token = mail.oauth_token(
        grant_type="authorization_code",
        code=data.code,
        code_verifier=saved["verifier"],
        redirect_uri=mail.settings()["redirectUri"],
    )
    address = mail.gmail(token["access_token"], "profile")["emailAddress"].casefold()
    if address != user.email.casefold():
        raise HTTPException(
            403, "Connect the same work email address you use to sign in."
        )
    if not token.get("refresh_token") or not mail.SCOPES.issubset(
        token.get("scope", "").split()
    ):
        raise HTTPException(
            403, "Allow both Gmail read and send access to connect your account."
        )
    mail.table().put_item(
        Item={
            **connection_key(user),
            "email": address,
            "refreshToken": token["refresh_token"],
        }
    )
    return {"email": address}


@router.delete("/connection")
def disconnect(user: CurrentUser):
    require_office(user)
    record = (
        mail.table()
        .delete_item(Key=connection_key(user), ReturnValues="ALL_OLD")
        .get("Attributes")
    )
    if record:
        mail.google_request(
            "POST",
            "https://oauth2.googleapis.com/revoke",
            data={"token": record["refreshToken"]},
        )
    return {"disconnected": True}


@router.get("/threads")
def search_threads(
    user: CurrentUser,
    q: str = Query(default="in:inbox", max_length=600),
    page: str | None = Query(default=None, max_length=1024),
):
    _, token = mailbox(user)
    params = {"q": q or "in:inbox", "maxResults": 15}
    if page:
        params["pageToken"] = page
    result = mail.gmail(token, "threads", params=params)
    return {
        "threads": [
            {"id": thread["id"], "snippet": html.unescape(thread.get("snippet", ""))}
            for thread in result.get("threads", [])
        ],
        "nextPage": result.get("nextPageToken"),
    }


@router.get("/threads/{thread_id}")
def open_thread(thread_id: ThreadId, user: CurrentUser):
    address, token = mailbox(user)
    result = mail.gmail(token, f"threads/{thread_id}", params={"format": "full"})
    messages = mail.ordered_messages(result)
    return {
        "messages": [
            {
                "id": message["id"],
                "from": mail.headers(message).get("from", ""),
                "date": mail.headers(message).get("date", ""),
                "subject": mail.headers(message).get("subject", ""),
                "body": (
                    mail.body_text(message["payload"])
                    or html.unescape(message.get("snippet", ""))
                )[:24000],
            }
            for message in messages[-20:]
        ],
        "reply": mail.reply_fields(messages, address),
        "earlierCount": max(0, len(messages) - 20),
    }


@router.post("/summary")
def summarize(data: GenerateRequest, user: CurrentUser):
    if not data.threadId:
        raise HTTPException(422, "Select a Gmail thread first.")
    _, token = mailbox(user)
    thread = mail.gmail(token, f"threads/{data.threadId}", params={"format": "full"})
    return {
        "text": mail.generate(
            data.instruction, mail.ordered_messages(thread), intent="summary"
        )
    }


@router.post("/draft")
def draft(data: GenerateRequest, user: CurrentUser):
    _, token = mailbox(user)
    if not data.threadId and not data.instruction:
        raise HTTPException(422, "Describe the email you want to write.")
    thread = (
        mail.gmail(token, f"threads/{data.threadId}", params={"format": "full"})
        if data.threadId
        else {}
    )
    return {
        "text": mail.generate(
            data.instruction, mail.ordered_messages(thread), intent="draft"
        )
    }


@router.post("/send")
def send(data: SendRequest, user: CurrentUser):
    address, token = mailbox(user)
    anchor = None
    if data.threadId:
        thread = mail.gmail(
            token, f"threads/{data.threadId}", params={"format": "metadata"}
        )
        messages = mail.ordered_messages(thread)
        if not messages or messages[-1]["id"] != data.anchorId:
            raise HTTPException(
                409,
                "The thread changed. Reopen it and review the reply before sending.",
            )
        anchor = messages[-1]
        expected_subject = mail.reply_fields(messages, address)["subject"].strip()
        if data.subject != expected_subject:
            raise HTTPException(
                422, "Keep the original subject when replying in a thread."
            )
    elif data.anchorId:
        raise HTTPException(422, "A reply must include its Gmail thread.")
    digest = hashlib.sha256(f"{user.id}:{data.requestId}".encode()).hexdigest()
    message_id = f"<{digest}@{address.rsplit('@', 1)[1]}>"
    raw = mail.encode_message(
        address, data.to, data.subject, data.body, message_id, anchor
    )
    payload = {"raw": raw}
    if data.threadId:
        payload["threadId"] = data.threadId

    store = mail.table()
    key = {"pk": f"send#{user.id}#{data.requestId}"}
    try:
        store.put_item(
            Item={**key, "expiresAt": int(time.time()) + 7 * 86400},
            ConditionExpression="attribute_not_exists(pk)",
        )
    except ClientError as error:
        if error.response["Error"]["Code"] != "ConditionalCheckFailedException":
            raise
        raise HTTPException(
            409, "This send was already submitted. Check your Gmail Sent folder."
        ) from None

    try:
        sent = mail.gmail(
            token, "messages/send", method="POST", json=payload, sending=True
        )
    except HTTPException as error:
        if error.status_code in (400, 403, 404, 409, 429):
            store.delete_item(Key=key)
        raise
    return {"id": sent["id"], "threadId": sent["threadId"]}
