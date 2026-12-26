"""Team workspaces: invites, what each role may do, and what happens when people leave."""
import pytest
from app.core.database import get_database
from app.main import app
from fastapi.testclient import TestClient

from tests.helpers import Person, make_recording, run_async, sentences

client = TestClient(app)
API = "/api/v1"
TEXT = sentences("The launch moved to the second week of October.", "Priya will tell the customers.")


def call(person: Person, method: str, path: str, body=None):
    return client.request(method, f"{API}{path}", json=body, headers=person.headers)


def join(owner: Person, workspace_id: str, person: Person, role: str) -> None:
    invite = call(owner, "POST", f"/workspaces/{workspace_id}/invites", {"role": role}).json()
    assert call(person, "POST", f"/workspace-invites/{invite['token']}/accept").status_code == 200


class Team:
    def __init__(self) -> None:
        self.owner, self.editor, self.viewer, self.stranger = map(Person, ("Olga", "Eddie", "Vera", "Sam"))
        self.id = call(self.owner, "POST", "/workspaces", {"name": " Launch team "}).json()["workspace_id"]
        join(self.owner, self.id, self.editor, "editor")
        join(self.owner, self.id, self.viewer, "viewer")
        self.job = make_recording(self.owner, "Launch call", TEXT)
        assert call(self.owner, "PUT", f"/workspaces/{self.id}/recordings/{self.job}").status_code == 200


@pytest.fixture(scope="module")
def team() -> Team:
    return Team()


READ = [
    ("GET", "/results/{job}", None),
    ("GET", "/status/{job}", None),
    ("GET", "/export/{job}/srt", None),
    ("GET", "/jobs/{job}/speakers/detect", None),
    ("PUT", "/jobs/{job}/progress", {"position": 4}),
    ("POST", "/jobs/{job}/ask", {"question": "When is the launch?"}),
    ("POST", "/auth/stream-token", {"scope": "media", "job_id": "{job}"}),
]
EDIT = [
    ("PUT", "/jobs/{job}/title", {"title": "Launch call"}),
    ("PUT", "/jobs/{job}/transcript", {"transcript": TEXT}),
    ("PUT", "/jobs/{job}/speakers", {"old_speaker": "Speaker 1", "new_speaker": "Speaker 1"}),
    ("PUT", "/jobs/{job}/action-items/0", {"done": True}),
    ("PUT", "/jobs/{job}/lens", {"lens": "overview"}),
]
OWNER_ONLY = [
    ("POST", "/jobs/{job}/share", None),
    ("DELETE", "/jobs/{job}/share", None),
    ("POST", "/jobs/{job}/retry", None),
    ("DELETE", "/jobs/{job}", None),
]


def fill(value, job):
    if isinstance(value, str):
        return value.replace("{job}", job)
    return {k: fill(v, job) for k, v in value.items()} if isinstance(value, dict) else value


@pytest.mark.parametrize(("method", "path", "body"), READ + EDIT + OWNER_ONLY)
def test_each_role_can_do_exactly_what_it_should(team, method, path, body):
    group = next(g for g in (READ, EDIT, OWNER_ONLY) if (method, path, body) in g)
    path, body = fill(path, team.job), fill(body, team.job)
    assert call(team.stranger, method, path, body).status_code == 404
    viewer, editor = (call(p, method, path, body).status_code for p in (team.viewer, team.editor))
    if group is READ:
        assert (viewer, editor) == (200, 200)
    elif group is EDIT:
        assert (viewer, editor) == (403, 200)
    else:
        assert (viewer, editor) == (404, 404)


def test_members_keep_their_own_place_and_do_not_see_private_details(team):
    call(team.owner, "PUT", f"/jobs/{team.job}/progress", {"position": 9})
    call(team.viewer, "PUT", f"/jobs/{team.job}/progress", {"position": 3})
    call(team.owner, "POST", f"/jobs/{team.job}/share")
    mine = call(team.owner, "GET", f"/results/{team.job}").json()
    theirs = call(team.viewer, "GET", f"/results/{team.job}").json()
    assert (mine["playback_position"], mine["access_role"], mine["workspace_ids"]) == (9, "owner", [team.id])
    assert mine["share_token"]
    assert (theirs["playback_position"], theirs["access_role"], theirs["workspace_ids"]) == (3, "viewer", [])
    assert theirs["share_token"] is None

    public = client.get(f"{API}/shared/{mine['share_token']}").json()
    assert (public["access_role"], public["workspace_ids"]) == ("viewer", [])
    listed = call(team.viewer, "GET", f"/workspaces/{team.id}").json()["recordings"][0]
    assert (listed["owner_name"], listed["playback_position"]) == ("Olga", 0)


def test_library_questions_include_shared_recordings_only_for_members(team):
    body = {"question": "When is the launch?"}
    assert call(team.viewer, "POST", "/ask", body).json()["citations"][0]["job_id"] == team.job
    assert call(team.stranger, "POST", "/ask", body).json()["citations"] == []
    scoped = {**body, "workspace_id": team.id}
    assert call(team.viewer, "POST", "/ask", scoped).json()["citations"]
    assert call(team.stranger, "POST", "/ask", scoped).status_code == 404


def test_only_owners_manage_the_workspace(team):
    changes = [
        ("PATCH", f"/workspaces/{team.id}", {"name": "Taken over"}),
        ("POST", f"/workspaces/{team.id}/invites", {"role": "editor"}),
        ("PUT", f"/workspaces/{team.id}/members/{team.editor.id}", {"role": "owner"}),
        ("DELETE", f"/workspaces/{team.id}/members/{team.owner.id}", None),
        ("DELETE", f"/workspaces/{team.id}", None),
    ]
    for change in changes:
        assert call(team.editor, *change).status_code == 403
        assert call(team.stranger, *change).status_code == 404
    detail = call(team.owner, "GET", f"/workspaces/{team.id}").json()
    assert detail["name"] == "Launch team"
    assert {m["name"]: m["role"] for m in detail["members"]} == {"Olga": "owner", "Eddie": "editor", "Vera": "viewer"}


def test_people_can_only_share_their_own_recordings(team):
    private = make_recording(team.stranger, "Private", TEXT)
    assert call(team.editor, "PUT", f"/workspaces/{team.id}/recordings/{private}").status_code == 404
    assert call(team.stranger, "PUT", f"/workspaces/{team.id}/recordings/{private}").status_code == 404
    own = make_recording(team.viewer, "Vera's", TEXT)
    assert call(team.viewer, "PUT", f"/workspaces/{team.id}/recordings/{own}").status_code == 403
    assert call(team.editor, "DELETE", f"/workspaces/{team.id}/recordings/{team.job}").status_code == 403


def test_an_invite_works_once_and_can_be_cancelled(team):
    path = f"/workspaces/{team.id}/invites"
    late, second = Person("Late"), Person("Second")
    invite = call(team.owner, "POST", path, {"role": "viewer"}).json()
    assert call(team.owner, "POST", path, {"role": "owner"}).status_code == 422
    # A member opening the link must not use it up.
    assert call(team.editor, "POST", f"/workspace-invites/{invite['token']}/accept").json()["role"] == "editor"
    assert call(late, "GET", f"/workspace-invites/{invite['token']}").json()["workspace_name"] == "Launch team"
    assert call(late, "POST", f"/workspace-invites/{invite['token']}/accept").json()["role"] == "viewer"
    assert call(second, "POST", f"/workspace-invites/{invite['token']}/accept").status_code == 404

    cancelled = call(team.owner, "POST", path, {"role": "viewer"}).json()
    stored = call(team.owner, "GET", f"/workspaces/{team.id}").json()["invites"]
    assert "token" not in stored[0]
    assert call(team.viewer, "GET", f"/workspaces/{team.id}").json()["invites"] == []
    call(team.owner, "DELETE", f"{path}/{cancelled['invite_id']}")
    assert call(second, "GET", f"/workspace-invites/{cancelled['token']}").status_code == 404
    call(team.owner, "DELETE", f"/workspaces/{team.id}/members/{late.id}")


def test_an_expired_invite_is_refused(team):
    async def _expire():
        from datetime import UTC, datetime

        await get_database()["workspaces"].update_one(
            {"workspace_id": team.id}, {"$set": {"invites.$[].expires_at": datetime(2020, 1, 1, tzinfo=UTC)}}
        )

    invite = call(team.owner, "POST", f"/workspaces/{team.id}/invites", {"role": "viewer"}).json()
    run_async(_expire())
    assert call(Person("Slow"), "POST", f"/workspace-invites/{invite['token']}/accept").status_code == 404


def test_leaving_ends_access_and_the_last_owner_cannot_leave():
    team = Team()
    theirs = make_recording(team.editor, "Eddie's notes", TEXT)
    call(team.editor, "PUT", f"/workspaces/{team.id}/recordings/{theirs}")
    assert call(team.owner, "GET", f"/results/{theirs}").status_code == 200

    members = f"/workspaces/{team.id}/members"
    assert call(team.owner, "DELETE", f"{members}/{team.owner.id}").status_code == 409
    assert call(team.owner, "PUT", f"{members}/{team.owner.id}", {"role": "viewer"}).status_code == 409

    token = call(team.editor, "POST", "/auth/stream-token", {"scope": "media", "job_id": team.job}).json()
    assert call(team.editor, "DELETE", f"{members}/{team.editor.id}").status_code == 200
    assert call(team.editor, "GET", f"/results/{team.job}").status_code == 404
    assert client.get(f"{API}/media/{team.job}?stream_token={token['stream_token']}").status_code == 404
    assert call(team.owner, "GET", f"/results/{theirs}").status_code == 404
    assert call(team.editor, "GET", f"/results/{theirs}").status_code == 200

    # With a second owner, the first one can go.
    assert call(team.owner, "PUT", f"{members}/{team.viewer.id}", {"role": "owner"}).status_code == 200
    assert call(team.owner, "DELETE", f"{members}/{team.owner.id}").status_code == 200
    # The first owner's recording left with them.
    assert call(team.viewer, "GET", f"/workspaces/{team.id}").json()["recordings"] == []
    assert call(team.viewer, "DELETE", f"/workspaces/{team.id}").status_code == 200
    assert call(team.owner, "GET", f"/results/{team.job}").json()["workspace_ids"] == []
