"""產生配樂、混音旁白，並輸出字幕檔。
用法：python3 audio.py   （需先完成 tts.py 與 record.js；會讀 build/frames/* 的格數來對齊時間）
輸出：build/music.wav、build/mix.wav、build/elysium-explainer.srt
配樂完全由程式合成（無版權疑慮）：慢速小調和弦鋪底 + 稀疏的鋼琴音 + 低頻風聲 + 殘響。"""
import json, os, subprocess, wave
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
BUILD = os.path.join(HERE, 'build')
SR = 44100
FPS = 24


def write_wav(path, x):
    x = np.clip(x, -1, 1)
    pcm = (x * 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(pcm.tobytes())


def read_audio(path):
    raw = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', path, '-f', 's16le', '-ac', '1', '-ar', str(SR), '-'])
    return np.frombuffer(raw, '<i2').astype(np.float64) / 32768


def lowpass(x, cutoff):
    # 頻域低通（平滑滾降）
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    X *= 1 / np.sqrt(1 + (f / cutoff) ** 4)
    return np.fft.irfft(X, len(x))


def midi(n):
    return 440 * 2 ** ((n - 69) / 12)


def make_music(T, seed=7):
    rng = np.random.default_rng(seed)
    n = int(T * SR)
    t = np.arange(n) / SR
    L = np.zeros(n); R = np.zeros(n)

    # D 小調的慢和弦進行：Dm9 – B♭maj7 – Gm9 – A7sus4（每個和弦 8 秒）
    chords = [
        [50, 57, 62, 65, 69, 76],   # Dm9
        [46, 53, 58, 62, 65, 69],   # B♭maj7
        [43, 50, 55, 58, 62, 69],   # Gm9
        [45, 52, 57, 62, 64, 67],   # A7sus4
    ]
    CH = 8.0
    for ci, start in enumerate(np.arange(0, T, CH)):
        notes = chords[ci % 4]
        s0 = int(start * SR); s1 = min(n, int((start + CH + 2.5) * SR))
        tt = t[s0:s1] - start
        env = np.minimum(1, tt / 2.2) * np.clip((CH + 2.5 - tt) / 2.5, 0, 1)
        env = env ** 1.5
        for k, m in enumerate(notes):
            f = midi(m + (12 if k >= 4 else 0) * 0)
            amp = 0.05 if k == 0 else 0.028
            for det, pan in ((-0.12, 0.3), (0.12, 0.7)):
                ff = f * 2 ** (det / 1200 * 10)
                ph = rng.uniform(0, 2 * np.pi)
                v = np.sin(2 * np.pi * ff * tt + ph) + 0.18 * np.sin(4 * np.pi * ff * tt + ph) + 0.06 * np.sin(6 * np.pi * ff * tt)
                v *= amp * env * (1 + 0.15 * np.sin(2 * np.pi * 0.11 * tt + k))
                L[s0:s1] += v * (1 - pan); R[s0:s1] += v * pan
        # 低音
        b = midi(notes[0] - 12)
        bv = 0.07 * env * np.sin(2 * np.pi * b * tt)
        L[s0:s1] += bv; R[s0:s1] += bv

    # 稀疏的鋼琴音（和弦內音，隨機時間）
    pt = 1.5
    while pt < T - 4:
        ci = int(pt // CH) % 4
        m = rng.choice(chords[ci][2:]) + rng.choice([0, 12])
        f = midi(m)
        s0 = int(pt * SR); s1 = min(n, s0 + int(4.5 * SR))
        tt = t[s0:s1] - pt
        env = (1 - np.exp(-tt / 0.004)) * np.exp(-tt / 1.4)
        v = sum(a * np.sin(2 * np.pi * f * h * (1 + 0.0004 * h * h) * tt) * np.exp(-tt * h * 0.35)
                for h, a in ((1, 1), (2, 0.42), (3, 0.2), (4, 0.09), (5, 0.05)))
        v *= 0.06 * env
        pan = rng.uniform(0.25, 0.75)
        L[s0:s1] += v * (1 - pan); R[s0:s1] += v * pan
        pt += rng.choice([1.5, 2.0, 2.5, 3.0, 4.0])

    # 風聲：棕噪音 + 低通 + 緩慢起伏
    for ch in (L, R):
        w = np.cumsum(rng.normal(0, 1, n)); w -= lowpass(w, 0.5)
        w = lowpass(w, 420)
        w /= np.max(np.abs(w)) + 1e-9
        ch += 0.035 * w * (0.6 + 0.4 * np.sin(2 * np.pi * 0.05 * t + rng.uniform(0, 6)))

    # 殘響：2.8 秒衰減的雜訊脈衝響應
    def reverb(x, seed):
        r = np.random.default_rng(seed)
        m = int(2.8 * SR)
        ir = r.normal(0, 1, m) * np.exp(-np.arange(m) / SR / 0.75)
        ir = lowpass(ir, 3500); ir /= np.sqrt(np.sum(ir ** 2))
        N = 1 << int(np.ceil(np.log2(len(x) + m)))
        y = np.fft.irfft(np.fft.rfft(x, N) * np.fft.rfft(ir, N), N)[:len(x)]
        return 0.62 * x + 0.5 * y
    L = reverb(L, 1); R = reverb(R, 2)

    fade = np.minimum(1, t / 3.0) * np.clip((T - t) / 4.0, 0, 1)
    out = np.stack([L * fade, R * fade], 1)
    out /= np.max(np.abs(out)) + 1e-9
    return out


def main():
    timing = json.load(open(os.path.join(BUILD, 'timing.json'), encoding='utf-8'))
    # 以實際錄到的格數決定每段長度，確保聲音和畫面對齊
    offsets, t = [], 0.0
    for sc in timing['scenes']:
        nframes = len([f for f in os.listdir(os.path.join(BUILD, 'frames', sc['id'])) if f.endswith('.jpg')])
        offsets.append(t)
        t += nframes / FPS
    T = t
    print(f'total {T:.2f}s')

    music = make_music(T)
    write_wav(os.path.join(BUILD, 'music.wav'), music * 0.9)

    n = music.shape[0]
    voice = np.zeros(n)
    srt = []
    for off, sc in zip(offsets, timing['scenes']):
        for ln in sc['lines']:
            a = read_audio(ln['file'])
            s0 = int((off + ln['start']) * SR)
            e = min(n, s0 + len(a))
            voice[s0:e] += a[:e - s0]
            srt.append((off + ln['start'], off + ln['start'] + ln['dur'] + 0.25, ln['text']))
    voice /= np.max(np.abs(voice)) + 1e-9
    voice *= 0.89

    # 旁白出現時把配樂壓低（ducking）
    env = np.abs(voice)
    k = int(0.03 * SR)
    env = np.convolve(env, np.ones(k) / k, mode='same')
    env = np.minimum(1, env / 0.05)
    # 放慢釋放：取 0.6 秒視窗內的最大值
    w = int(0.6 * SR)
    pad = np.pad(env, (w, w), mode='edge')
    from numpy.lib.stride_tricks import sliding_window_view
    env = sliding_window_view(pad[::441], 2 * w // 441 + 1).max(axis=1)
    env = np.repeat(env, 441)[:n]
    env = np.pad(env, (0, max(0, n - len(env))), mode='edge')
    k = int(0.25 * SR)
    env = np.convolve(env, np.ones(k) / k, mode='same')
    gain = 0.30 - 0.17 * env          # 沒有旁白時 0.30、說話時 0.13
    mix = music * gain[:, None] + voice[:, None]
    mix /= max(1.0, np.max(np.abs(mix)) / 0.97)
    write_wav(os.path.join(BUILD, 'mix.wav'), mix)

    def ts(x):
        ms = int(round(x * 1000)); h, ms = divmod(ms, 3600000); m, ms = divmod(ms, 60000); s, ms = divmod(ms, 1000)
        return f'{h:02d}:{m:02d}:{s:02d},{ms:03d}'
    with open(os.path.join(BUILD, 'elysium-explainer.srt'), 'w', encoding='utf-8') as f:
        for i, (a, b, text) in enumerate(srt, 1):
            f.write(f'{i}\n{ts(a)} --> {ts(b)}\n{text}\n\n')
    json.dump({'offsets': offsets, 'total': T}, open(os.path.join(BUILD, 'offsets.json'), 'w'))


if __name__ == '__main__':
    main()
