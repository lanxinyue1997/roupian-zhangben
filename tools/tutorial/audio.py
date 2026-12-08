# 用代码合成背景音乐和音效（不用外部素材，没有版权问题）
import json, wave, numpy as np
SR = 44100
d = json.load(open('events.json'))
start = next(e['t'] for e in d['events'] if e['type'] == 'start')
end = next(e['t'] for e in d['events'] if e['type'] == 'end')
N = int((end - start + 0.6) * SR)
rng = np.random.default_rng(7)

def env(n, a, r):  # attack / release in samples
    e = np.ones(n); a = max(1, a); r = max(1, r)
    e[:a] = np.linspace(0, 1, a); e[-r:] *= np.linspace(1, 0, r); return e
def hz(m): return 440 * 2 ** ((m - 69) / 12)

# ---------- 背景音乐：温和的五声音阶拨弦 + 柔和和弦 ----------
bgm = np.zeros((N, 2))
beat = 60 / 84
chords = [(48, [60, 64, 67]), (45, [57, 60, 64]), (41, [57, 60, 65]), (43, [55, 59, 62])]  # C Am F G
penta = {0: [72, 74, 76, 79, 81], 1: [69, 72, 74, 76, 81], 2: [69, 72, 74, 77, 81], 3: [67, 71, 74, 79, 83]}
def add(buf, t0, sig, pan=0.0, gain=1.0):
    i = int(t0 * SR); j = min(N, i + len(sig))
    if i >= N or j <= i: return
    s = sig[: j - i] * gain
    buf[i:j, 0] += s * (1 - pan) ; buf[i:j, 1] += s * (1 + pan)
def pluck(f, dur=1.6):
    n = int(dur * SR); t = np.arange(n) / SR; s = np.zeros(n)
    for k, a in enumerate([1, .55, .32, .18, .1, .06], start=1):
        s += a * np.sin(2 * np.pi * f * k * t) * np.exp(-t * (2.2 + 1.6 * k))
    s *= env(n, int(.004 * SR), int(.05 * SR)); return s
def pad(notes, dur):
    n = int(dur * SR); t = np.arange(n) / SR; s = np.zeros(n)
    for m in notes:
        f = hz(m)
        s += np.sin(2 * np.pi * f * t) + .25 * np.sin(2 * np.pi * 2 * f * t + .3) + .4 * np.sin(2 * np.pi * f * 1.003 * t)
    s *= env(n, int(.9 * SR), int(1.2 * SR)) / len(notes); return s
t = 0.0; bar = 0
while t < N / SR:
    ci = bar % 4; root, notes = chords[ci]
    add(bgm, t, pad(notes, beat * 4 + 1.0), 0, 0.055)
    nb = int(.9 * SR); tt = np.arange(nb) / SR
    bass = np.sin(2 * np.pi * hz(root) * tt) * np.exp(-tt * 3) * env(nb, 200, 2000)
    add(bgm, t, bass, 0, 0.10); add(bgm, t + beat * 2, bass, 0, 0.07)
    for k in range(8):  # 八分音符，稀疏一点
        if rng.random() < (0.62 if k % 2 == 0 else 0.3):
            m = penta[ci][rng.integers(0, 5)]
            add(bgm, t + k * beat / 2, pluck(hz(m)), rng.uniform(-.4, .4), 0.075 if k % 2 == 0 else 0.05)
    t += beat * 4; bar += 1
fade = np.ones(N); fi = int(1.5 * SR); fo = int(2.8 * SR)
fade[:fi] = np.linspace(0, 1, fi); fade[-fo:] = np.linspace(1, 0, fo)
bgm *= fade[:, None]

# ---------- 音效 ----------
def tap():
    n = int(.09 * SR); tt = np.arange(n) / SR
    f = 700 + 600 * np.exp(-tt * 60)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 45) * env(n, 30, 200)
def key():
    n = int(.03 * SR); tt = np.arange(n) / SR
    return np.sin(2 * np.pi * 2100 * tt) * np.exp(-tt * 160) * .5
def dele():
    n = int(.12 * SR); tt = np.arange(n) / SR
    f = 320 + 300 * np.exp(-tt * 30)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 30) * env(n, 30, 300)
def bell(f, dur=1.4):
    n = int(dur * SR); tt = np.arange(n) / SR; s = np.zeros(n)
    for k, a, dc in [(1, 1, 3), (2.76, .35, 6), (5.4, .15, 10)]:
        s += a * np.sin(2 * np.pi * f * k * tt) * np.exp(-tt * dc)
    return s * env(n, 60, 500)
def ding():
    s = np.zeros(int(1.6 * SR)); a = bell(1318.5); b = bell(1760)
    s[:len(a)] += a; o = int(.13 * SR); s[o:o + len(b)] += b[: len(s) - o]; return s * .6
def whoosh():
    n = int(.7 * SR); w = rng.standard_normal(n); tt = np.arange(n) / SR
    out = np.zeros(n); y = 0.0
    cut = 0.02 + 0.25 * np.sin(np.pi * tt / tt[-1]) ** 2   # 一阶低通，截止频率先升后降
    for i in range(n):
        y += cut[i] * (w[i] - y); out[i] = y
    return out * np.sin(np.pi * tt / tt[-1]) ** 1.5 * 1.6
SFX = {'tap': (tap(), .32), 'key': (key(), .16), 'del': (dele(), .32), 'ding': (ding(), .30), 'whoosh': (whoosh(), .30)}
sfx = np.zeros((N, 2))
for e in d['events']:
    if e['type'] in SFX:
        sig, g = SFX[e['type']]
        add(sfx, e['t'] - start, sig, 0, g)

mix = bgm + sfx
mix = np.tanh(mix * 1.1) / np.tanh(1.1)
peak = np.abs(mix).max(); mix = mix / peak * 0.89
w = wave.open('audio.wav', 'wb'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
w.writeframes((mix * 32767).astype('<i2').tobytes()); w.close()
print('audio sec', round(N / SR, 1), 'bgm rms dB', round(20 * np.log10(np.sqrt((bgm ** 2).mean()) / peak), 1))
