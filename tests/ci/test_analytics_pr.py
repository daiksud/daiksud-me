import os
from pathlib import Path
import subprocess
import tempfile
import unittest


SCRIPTS = Path(__file__).resolve().parents[2] / "scripts" / "analytics"
BRANCH = "automation/daily-analytics"
ARCHIVE = "public/_analytics"


class AnalyticsPullRequestTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.dir = Path(temp.name)
        self.env = {
            **os.environ,
            "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1",
            "GIT_AUTHOR_NAME": "Test", "GIT_AUTHOR_EMAIL": "test@example.org",
            "GIT_COMMITTER_NAME": "Test", "GIT_COMMITTER_EMAIL": "test@example.org",
            "GITHUB_OUTPUT": str(self.dir / "output"),
            "GITHUB_REPOSITORY": "example/site", "GITHUB_REPOSITORY_OWNER": "example",
            "DATA_BRANCH": BRANCH, "PATH": f"{self.dir}:{os.environ['PATH']}",
        }
        gh = self.dir / "gh"
        gh.write_text("""#!/bin/sh
case "$*" in
  *state=all*) echo "$CLOSED_HEAD" ;;
  *state=open*) echo "$OPEN_PR" ;;
  "auth setup-git") ;;
  "pr create"*) test -z "$FAIL_CREATE" && echo created >> "$GITHUB_OUTPUT" ;;
  *) exit 1 ;;
esac
""")
        gh.chmod(0o755)
        self.git("init", "--bare", "remote.git")
        self.git("init", "-b", "main")
        self.git("remote", "add", "origin", str(self.dir / "remote.git"))
        self.archive = self.dir / ARCHIVE
        self.archive.parent.mkdir()
        self.archive.write_text("published\n")
        self.git("add", ARCHIVE)
        self.git("commit", "-m", "seed")
        self.git("push", "origin", "main")

    def command(self, *args, **options):
        return subprocess.run(args, cwd=self.dir, env=self.env, capture_output=True,
                              text=True, check=options.get("check", True))

    def git(self, *args):
        return self.command("git", *args).stdout.strip()

    def prepare(self):
        self.git("reset", "--hard", "main")
        self.git("fetch", "--prune", "origin")
        output = Path(self.env["GITHUB_OUTPUT"])
        output.write_text("")
        self.command("bash", SCRIPTS / "prepare-pr.sh")
        outputs = dict(line.split("=", 1) for line in output.read_text().splitlines())
        self.env["PENDING_HEAD"] = outputs.get("head", "")
        self.env["REUSE_PENDING"] = outputs.get("reuse", "")

    def publish(self, **options):
        return self.command("bash", SCRIPTS / "publish-pr.sh", **options)

    def remote_head(self):
        return self.git("ls-remote", "origin", f"refs/heads/{BRANCH}").split()[0]

    def test_retry_recovers_unpublished_data_and_updates_one_branch(self):
        self.prepare()
        self.archive.write_text("published\nday one\n")
        self.env["FAIL_CREATE"] = "1"
        self.assertNotEqual(self.publish(check=False).returncode, 0)
        first = self.remote_head()

        # A fresh checkout of main must recover a push that never got a PR.
        self.git("reset", "--hard", "origin/main")
        self.env.pop("FAIL_CREATE")
        self.prepare()
        self.assertEqual(self.archive.read_text(), "published\nday one\n")
        self.publish()
        self.assertEqual(self.remote_head(), first)
        self.assertIn("created", Path(self.env["GITHUB_OUTPUT"]).read_text())

        self.env["OPEN_PR"] = "42"
        self.git("reset", "--hard", "origin/main")
        (self.dir / "article").write_text("unrelated main update")
        self.git("add", "article")
        self.git("commit", "-m", "main advanced")
        base = self.git("rev-parse", "HEAD")
        self.prepare()
        self.publish()
        self.assertEqual(self.remote_head(), first)
        self.prepare()
        self.archive.write_text(self.archive.read_text() + "day two\n")
        self.publish()
        second = self.remote_head()
        self.assertEqual(self.git("rev-parse", f"{second}^"), base)
        self.assertEqual(self.git("show", f"{second}:{ARCHIVE}"), "published\nday one\nday two")
        self.assertNotIn("created", Path(self.env["GITHUB_OUTPUT"]).read_text())

    def test_closed_head_is_ignored_and_a_new_push_is_recovered(self):
        self.prepare()
        self.archive.write_text("discarded\n")
        self.publish()
        self.env["CLOSED_HEAD"] = self.remote_head()
        self.git("reset", "--hard", "origin/main")
        self.prepare()
        self.assertEqual(self.archive.read_text(), "published\n")
        self.publish()
        self.assertEqual(self.remote_head(), self.env["CLOSED_HEAD"])
        self.archive.write_text("published\nnew day\n")
        self.publish()
        self.git("reset", "--hard", "origin/main")
        self.prepare()
        self.assertEqual(self.archive.read_text(), "published\nnew day\n")

    def test_conflicting_observations_leave_main_and_the_pending_branch_intact(self):
        self.prepare()
        self.archive.write_text("pending observation\n")
        self.publish()
        pending = self.remote_head()
        self.git("reset", "--hard", "origin/main")
        self.archive.write_text("corrected observation\n")
        self.git("add", ARCHIVE)
        self.git("commit", "-m", "correct observation")
        with self.assertRaises(subprocess.CalledProcessError):
            self.prepare()
        self.assertEqual(self.archive.read_text(), "corrected observation\n")
        self.assertEqual(self.remote_head(), pending)

    def test_correction_that_matches_main_retires_an_open_update(self):
        self.prepare()
        self.archive.write_text("pending observation\n")
        self.publish()
        self.git("reset", "--hard", "origin/main")
        self.env["OPEN_PR"] = "42"
        self.prepare()
        self.archive.write_text("published\n")
        self.publish()
        self.assertEqual(self.git("ls-remote", "origin", f"refs/heads/{BRANCH}"), "")

    def test_concurrent_branch_change_is_preserved_and_unrelated_files_are_rejected(self):
        self.prepare()
        (self.dir / "unexpected").write_text("another contributor's change")
        self.git("add", "unexpected")
        self.git("commit", "-m", "other change")
        foreign = self.git("rev-parse", "HEAD")
        self.git("push", "origin", f"HEAD:refs/heads/{BRANCH}")
        self.git("reset", "--hard", "origin/main")
        self.archive.write_text("new analytics")
        self.assertNotEqual(self.publish(check=False).returncode, 0)
        self.assertEqual(self.remote_head(), foreign)
        self.git("reset", "--hard", "origin/main")
        with self.assertRaises(subprocess.CalledProcessError):
            self.prepare()
        self.assertEqual(self.archive.read_text(), "published\n")
