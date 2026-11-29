"""常駐ループ全体を、偽のスキャナ・偽のスピーカーで動かすテスト。"""

import pytest

from announcer import main as main_mod
from announcer import speaker as speaker_mod
from announcer.config import load_config
from announcer.scanner import ScanError

MAC = "a4:5e:60:12:34:56"


class FakePlayer:
    played = []

    def __init__(self, device=None):
        pass

    def describe(self):
        return "fake"

    def play(self, path):
        FakePlayer.played.append(path.stat().st_size)


class FakeTTS:
    texts = []

    def __init__(self, *a, **k):
        pass

    def status(self):
        return [("fake", True)]

    def synthesize(self, text):
        FakeTTS.texts.append(text)
        return [0.1] * 4800, "fake"


def test_run_monitor_end_to_end(tmp_path, monkeypatch):
    cfg_path = tmp_path / "config.yaml"
    cfg_path.write_text(f"""
members:
  - name: Ann
    reading: アン
    macs: ["{MAC}"]
presence:
  grace_minutes: 0.02   # 1.2秒
night_mode:
  enabled: false
announcements:
  arrive: ["{{name}}が到着します"]
  depart: ["{{name}}が発車しました"]
""", encoding="utf-8")
    cfg = load_config(cfg_path)
    cfg.raw["presence"]["scan_interval_seconds"] = 0.1  # テスト用に短縮（ループは最低1秒待つ）

    # 見える → 見えない×2 → スキャン失敗 → 見える → 終了
    script = [
        {MAC: "192.168.1.5", "gw": "192.168.1.1"},
        {"gw": "192.168.1.1"},
        {"gw": "192.168.1.1"},
        ScanError("一時的な失敗"),
        {},  # 0台 = 失敗扱い
        {MAC: "192.168.1.5", "gw": "192.168.1.1"},
        KeyboardInterrupt(),
    ]

    class FakeScanner:
        def describe(self):
            return "fake"

        def scan(self):
            item = script.pop(0)
            if isinstance(item, BaseException):
                raise item
            return item

    monkeypatch.setattr(main_mod, "create_scanner", lambda _cfg: FakeScanner())
    monkeypatch.setattr(speaker_mod, "Player", FakePlayer)
    monkeypatch.setattr(speaker_mod, "TTS", FakeTTS)
    FakePlayer.played.clear()
    FakeTTS.texts.clear()

    with pytest.raises(KeyboardInterrupt):
        main_mod.run_monitor(cfg)

    assert FakeTTS.texts == ["アンが発車しました", "アンが到着します"]
    assert len(FakePlayer.played) == 2
    assert (tmp_path / "state.json").exists()


def test_cli_test_mode_writes_wav(tmp_path, monkeypatch):
    cfg_path = tmp_path / "config.yaml"
    cfg_path.write_text(f"members:\n  - name: Ann\n    reading: アン\n    macs: ['{MAC}']\n", encoding="utf-8")
    monkeypatch.setattr(speaker_mod, "TTS", FakeTTS)
    monkeypatch.setattr(speaker_mod, "Player", FakePlayer)
    out = tmp_path / "out.wav"
    assert main_mod.main(["-c", str(cfg_path), "--test-arrive", "--ignore-night", "--output-wav", str(out)]) == 0
    assert out.stat().st_size > 48000 * 2 * 3  # 無音1秒+チャイム+音声
    assert (tmp_path / "logs" / "announcer.log").read_text(encoding="utf-8").count("発話[到着] Ann") == 1
    assert main_mod.main(["-c", str(cfg_path), "--test-leave", "Nobody"]) == 2
