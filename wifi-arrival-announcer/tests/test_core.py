import json
import random
import threading
from datetime import datetime, time as dtime
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import pytest

from announcer import chime
from announcer.audio import SAMPLE_RATE, read_wav, resample, to_wav_bytes, write_wav
from announcer.config import ConfigError, Member, is_randomized_mac, load_config, normalize_mac
from announcer.nightmode import NightMode, in_window
from announcer.phrases import PhraseBook
from announcer.presence import ARRIVE, AWAY, DEPART, HOME, UNKNOWN, PresenceTracker
from announcer.scanner import ArpScanScanner
from announcer.tts import TTS, TTSError, VoicevoxEngine

MAC = "a4:5e:60:12:34:56"


def member(name="Ann", grace=600, macs=(MAC,)):
    return Member(name=name, reading="アン", macs=list(macs), line=1, grace_seconds=grace)


def write_cfg(tmp_path, text):
    p = tmp_path / "config.yaml"
    p.write_text(text, encoding="utf-8")
    return p


# ------------------------------------------------------------------ config


def test_normalize_mac():
    assert normalize_mac("A4-5E-60-12-34-56") == MAC
    assert normalize_mac("a45e.6012.3456") == MAC
    with pytest.raises(ValueError):
        normalize_mac("a4:5e:60")


def test_randomized_mac():
    assert is_randomized_mac("da:a1:19:00:00:01")
    assert not is_randomized_mac(MAC)


def test_load_config_defaults_and_members(tmp_path):
    cfg = load_config(write_cfg(tmp_path, f"""
members:
  - name: Ann
    reading: アン
    macs: ["{MAC.upper()}"]
  - name: Bob
    mac: 11-22-33-44-55-66
    line: 2
    grace_minutes: 3
presence:
  grace_minutes: 15
"""))
    ann, bob = cfg.members
    assert ann.macs == [MAC] and ann.grace_seconds == 900 and ann.line == 1
    assert bob.macs == ["11:22:33:44:55:66"] and bob.grace_seconds == 180 and bob.reading == "Bob"
    assert cfg.section("night_mode")["start"] == "23:00"


@pytest.mark.parametrize("body,msg", [
    ("members:\n  - name: A\n    macs: [zz]\n", "MAC"),
    (f"members:\n  - name: A\n    macs: ['{MAC}']\n  - name: B\n    macs: ['{MAC}']\n", "両方"),
    ("night_mode:\n  start: '25:00'\n", "HH:MM"),
    ("announcements:\n  arrive: []\n", "arrive"),
])
def test_config_errors(tmp_path, body, msg):
    with pytest.raises(ConfigError, match=msg):
        load_config(write_cfg(tmp_path, body))


def test_example_config_loads():
    cfg = load_config(Path(__file__).parent.parent / "config.example.yaml")
    assert cfg.members[0].name == "Ann"


# ------------------------------------------------------------------ presence


def test_startup_is_silent_then_arrive_and_depart():
    m = member(grace=600)
    t = PresenceTracker([m], scan_interval=30)
    # 起動直後に見えた → HOME だがアナウンスなし
    assert t.update({MAC: "192.168.1.5"}, 0) == []
    assert t.states["Ann"].state == HOME
    # 9分半見えなくても在宅のまま（画面オフ対策の猶予）
    for s in range(30, 600, 30):
        assert t.update({"other": "x"}, s) == []
    assert t.states["Ann"].state == HOME
    # 10分見えなかったら発車
    ev = t.update({"other": "x"}, 600)
    assert [e.kind for e in ev] == [DEPART]
    assert t.states["Ann"].state == AWAY
    # 戻ってきたら到着
    ev = t.update({MAC: "192.168.1.5"}, 2000)
    assert [e.kind for e in ev] == [ARRIVE]
    # 見え続けても再アナウンスしない
    assert t.update({MAC: "192.168.1.5"}, 2030) == []


def test_brief_absence_resets_grace():
    t = PresenceTracker([member(grace=600)], 300)  # 間隔300秒 → 900秒までの空白は許容
    t.update({MAC: "ip"}, 0)
    t.update({}, 500)          # 一時的に見えない
    t.update({MAC: "ip"}, 530)  # また見えた → 猶予リセット
    assert t.update({}, 1000) == []  # 530から470秒しか経っていない
    assert [e.kind for e in t.update({}, 1130)] == [DEPART]


def test_unknown_to_away_is_silent():
    t = PresenceTracker([member(grace=600)], 300)
    assert t.update({"x": "y"}, 0) == []
    assert t.update({"x": "y"}, 600) == []
    assert t.states["Ann"].state == AWAY
    assert [e.kind for e in t.update({MAC: "ip"}, 700)] == [ARRIVE]


def test_scan_gap_restarts_grace():
    """PCのスリープ等で長時間スキャンできなかった後、即「発車」にしない。"""
    t = PresenceTracker([member(grace=600)], 30)
    t.update({MAC: "ip"}, 0)
    t.update({}, 30)
    assert t.update({}, 3600) == []          # 1時間ぶりのスキャン: 数え直し
    for s in range(3630, 3600 + 600, 30):
        assert t.update({}, s) == []
    assert [e.kind for e in t.update({}, 3600 + 600)] == [DEPART]


def test_multiple_members_and_multiple_macs():
    a = member("Ann", macs=(MAC, "a4:5e:60:00:00:02"))
    b = member("Bob", macs=("11:22:33:44:55:66",))
    t = PresenceTracker([a, b], 300)
    t.update({"x": "y"}, 0)
    t.update({"x": "y"}, 600)  # 2人とも AWAY
    ev = t.update({"a4:5e:60:00:00:02": "ip1", "11:22:33:44:55:66": "ip2"}, 700)
    assert sorted((e.member.name, e.kind) for e in ev) == [("Ann", ARRIVE), ("Bob", ARRIVE)]


def test_state_save_and_restore(tmp_path):
    p = tmp_path / "state.json"
    t = PresenceTracker([member(grace=600)], 30)
    t.update({MAC: "ip"}, 1000)
    t.save(p, 1000)
    assert json.loads(p.read_text(encoding="utf-8"))["members"]["Ann"]["state"] == HOME

    recent = PresenceTracker([member(grace=600)], 30)
    recent.load(p, 1300)
    assert recent.states["Ann"].state == HOME
    stale = PresenceTracker([member(grace=600)], 30)
    stale.load(p, 5000)
    assert stale.states["Ann"].state == UNKNOWN

    p.write_text("{broken", encoding="utf-8")
    PresenceTracker([member()], 30).load(p, 0)  # 壊れていても落ちない


def test_wifi_off_on_scenario():
    """完了条件: スマホのWi-Fiオフ→オンで、猶予時間に応じて正しくアナウンス。"""
    t = PresenceTracker([member(grace=600)], 30)
    events = []
    now = 0
    def tick(present, minutes):
        nonlocal now
        for _ in range(int(minutes * 2)):
            now += 30
            events.extend((now, e.kind) for e in t.update({MAC: "ip"} if present else {"gw": "ip"}, now))
    tick(True, 5)     # 在宅（起動時）
    tick(False, 5)    # Wi-Fiオフ5分 → 猶予内なので何も起きない
    tick(True, 5)     # オン
    assert events == []
    tick(False, 15)   # Wi-Fiオフ15分 → 10分の時点で発車
    assert [k for _, k in events] == [DEPART]
    off_at = 15 * 60  # 15分の時点でオフ（最後に見えたのは15分）
    assert events[0][0] - off_at == 600
    tick(True, 1)     # オン → 到着
    assert [k for _, k in events] == [DEPART, ARRIVE]


# ------------------------------------------------------------------ night mode / phrases


def test_night_window():
    s, e = dtime(23, 0), dtime(7, 0)
    assert in_window(dtime(23, 0), s, e) and in_window(dtime(3, 0), s, e)
    assert not in_window(dtime(7, 0), s, e) and not in_window(dtime(12, 0), s, e)
    assert in_window(dtime(13, 0), dtime(12, 0), dtime(14, 0))
    assert not in_window(dtime(1, 0), dtime(5, 0), dtime(5, 0))


def test_night_policy():
    quiet = NightMode({"enabled": True, "start": "23:00", "end": "07:00", "action": "quiet", "volume": 0.2})
    assert quiet.policy(datetime(2026, 1, 1, 23, 30)).volume == 0.2
    assert quiet.policy(datetime(2026, 1, 1, 12, 0)).volume == 1.0
    mute = NightMode({"enabled": True, "start": "23:00", "end": "07:00", "action": "mute"})
    assert not mute.policy(datetime(2026, 1, 1, 1, 0)).play
    off = NightMode({"enabled": False, "start": "23:00", "end": "07:00", "action": "mute"})
    assert off.policy(datetime(2026, 1, 1, 1, 0)).play


def test_phrases_render_and_variety():
    book = PhraseBook({
        "arrive": ["まもなく{line}番線に{name}が到着。{unknown}", "{time}、{name}到着"],
        "depart": ["{name}発車。次は{next}、{next}"],
        "next_stations": ["駅前", "会社"],
    }, rng=random.Random(1))
    m = Member("Ann", "アン", [MAC], line=3)
    seen = set()
    for _ in range(6):
        p = book.make("arrive", m, datetime(2026, 1, 1, 18, 5))
        seen.add(p.display)
        assert "アン" in p.speech and "Ann" in p.display
    assert seen == {"まもなく3番線にAnnが到着。{unknown}", "18時5分、Ann到着"}
    d = book.make("depart", m).display
    a, b = d.split("次は")[1].split("、")
    assert a == b  # 同じ文中の {next} は同じ駅


# ------------------------------------------------------------------ audio


def test_wav_roundtrip_and_resample(tmp_path):
    samples = [0.0, 0.5, -0.5, 1.0]
    back, sr = read_wav(to_wav_bytes(samples, 24000))
    assert sr == 24000 and all(abs(a - b) < 1e-3 for a, b in zip(samples, back))
    assert len(resample([0.0] * 24000, 24000, 48000)) == 48000
    p = write_wav(tmp_path / "a" / "x.wav", samples)
    assert read_wav(p)[1] == SAMPLE_RATE


def test_chime_is_generated():
    a = chime.arrive_chime()
    assert 2 * SAMPLE_RATE < len(a) < 4 * SAMPLE_RATE
    assert 0.9 < max(abs(x) for x in a) <= 0.951
    assert len(chime.depart_chime()) > SAMPLE_RATE


# ------------------------------------------------------------------ scanner


def test_arpscan_parse():
    out = "192.168.1.1\t00:11:22:33:44:55\tVendor\n192.168.1.20\tA4:5E:60:12:34:56\t(Unknown)\ngarbage\n"
    assert ArpScanScanner.parse(out) == {"00:11:22:33:44:55": "192.168.1.1", MAC: "192.168.1.20"}


# ------------------------------------------------------------------ TTS


class _FakeVoicevox(BaseHTTPRequestHandler):
    requests = []

    def log_message(self, *a):
        pass

    def _send(self, body, ctype):
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/version":
            self._send(b'"0.20.0"', "application/json")
        elif self.path == "/speakers":
            self._send(json.dumps([{"name": "テスト", "styles": [{"id": 8, "name": "ノーマル"}]}]).encode(), "application/json")

    def do_POST(self):
        length = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(length)
        _FakeVoicevox.requests.append((self.path, body))
        if self.path.startswith("/audio_query"):
            self._send(json.dumps({"speedScale": 1.0, "outputSamplingRate": 24000}).encode(), "application/json")
        else:
            q = json.loads(body)
            self._send(to_wav_bytes([0.1] * 1000, q["outputSamplingRate"]), "audio/wav")


@pytest.fixture
def voicevox_server():
    srv = HTTPServer(("127.0.0.1", 0), _FakeVoicevox)
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()
    _FakeVoicevox.requests.clear()
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()


def test_voicevox_engine(voicevox_server):
    eng = VoicevoxEngine({"url": voicevox_server, "speaker": 8, "speed_scale": 1.2})
    assert eng.available()
    samples, sr = eng.synthesize("まもなく到着します")
    assert sr == 48000 and len(samples) == 1000
    path, body = _FakeVoicevox.requests[1]
    assert path == "/synthesis?speaker=8" and json.loads(body)["speedScale"] == 1.2
    assert "text=" in _FakeVoicevox.requests[0][0]
    assert eng.speakers() == [(8, "テスト（ノーマル）")]


def test_tts_falls_back_and_caches(tmp_path, voicevox_server):
    calls = []

    class Broken:
        name = "broken"
        def available(self): return True
        def synthesize(self, text): raise TTSError("down")

    class Good:
        name = "good"
        def available(self): return True
        def synthesize(self, text):
            calls.append(text)
            return [0.2] * 2400, 24000

    tts = TTS({"engine": "auto"}, tmp_path)
    tts.engines = [Broken(), Good()]
    samples, used = tts.synthesize("テスト")
    assert used == "good" and len(samples) == 4800
    assert not list(tmp_path.glob("*.wav"))  # 代替エンジンの声はキャッシュしない

    tts.engines = [Good()]
    tts.synthesize("テスト")
    assert tts.synthesize("テスト")[1] == "cache"
    assert calls == ["テスト", "テスト"]

    tts.engines = [Broken()]
    with pytest.raises(TTSError):
        tts.synthesize("別の文")
