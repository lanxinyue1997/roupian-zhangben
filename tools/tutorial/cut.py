import json, subprocess, os
d = json.load(open('events.json'))
s = next(e['t'] for e in d['events'] if e['type'] == 'start')
end = next(e['t'] for e in d['events'] if e['type'] == 'end') - s
ch = [e for e in d['events'] if e['type'] == 'chapter']
os.makedirs('out', exist_ok=True)
for i, c in enumerate(ch):
    if c['title'] in ('片头', '片尾'): continue
    a = c['t'] - s; b = ch[i + 1]['t'] - s
    name = 'out/%02d-%s.mp4' % (c['n'], c['title'].replace('：', '-').replace('，', ''))
    dur = b - a
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', '%.3f' % a, '-t', '%.3f' % dur, '-i', 'full.mp4',
        '-af', 'afade=t=in:d=0.4,afade=t=out:st=%.3f:d=0.8' % (dur - 0.8),
        '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', name], check=True)
    print(name, round(dur, 1))
