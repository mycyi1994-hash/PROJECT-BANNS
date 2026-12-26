"""Per-utterance worker. Audio is 16 kHz mono PCM on stdin and is never written to disk."""
import io
import sys
import wave
from pathlib import Path

import numpy as np

mode, root, language = sys.argv[1:]
root = Path(root)
if mode == "listen":
    from pywhispercpp.model import Model
    samples = np.frombuffer(sys.stdin.buffer.read(), dtype="<i2").astype(np.float32) / 32768
    if 4000 <= len(samples) <= 480000 and np.max(np.abs(samples)) >= 0.015:
        # Common instrument names are often decoded as unrelated Korean nouns.
        vocabulary = ("비트코인, 이더리움, 솔라나, 리플, 바이낸스, 거래량, 종가." if language == "ko"
                      else "Bitcoin, Ethereum, Solana, Ripple, Binance, volume, close.")
        model = Model(str(root / "stt.bin"), n_threads=3, language=language,
                      initial_prompt=vocabulary, print_progress=False, print_realtime=False, print_timestamps=False,
                      audio_ctx=min(1500, len(samples) // 320 + 70), no_context=True, suppress_blank=True)
        text = " ".join(segment.text.strip() for segment in model.transcribe(samples)).strip()
        if text and text != vocabulary:
            print(text, end="")
elif mode == "speak" and language == "ko":
    import sherpa_onnx as so
    path = root / "vits-mimic3-ko_KO-kss_low"
    voice = so.OfflineTtsVitsModelConfig(model=str(path / "ko_KO-kss_low.onnx"),
            tokens=str(path / "tokens.txt"), data_dir=str(path / "espeak-ng-data"))
    config = so.OfflineTtsConfig(model=so.OfflineTtsModelConfig(vits=voice, num_threads=2))
    audio = so.OfflineTts(config).generate(sys.stdin.buffer.read().decode("utf8"), sid=0, speed=1.05)
    output = io.BytesIO()
    with wave.open(output, "wb") as wav:
        wav.setparams((1, 2, audio.sample_rate, 0, "NONE", ""))
        wav.writeframes((np.clip(audio.samples, -1, 1) * 32767).astype("<i2").tobytes())
    sys.stdout.buffer.write(output.getvalue())
else:
    sys.exit(2)
