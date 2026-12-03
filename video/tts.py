"""把 narration.json 的每一句旁白轉成語音，並輸出時間表 build/timing.json。
語音使用 Microsoft Edge 線上 TTS（edge-tts），需要網路。"""
import asyncio, json, os, subprocess, sys
import edge_tts

HERE = os.path.dirname(os.path.abspath(__file__))
BUILD = os.path.join(HERE, 'build')

def duration(path):
    out = subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path])
    return float(out)

async def say(text, out, voice, rate):
    if os.path.exists(out) and os.path.getsize(out) > 0:
        return
    c = edge_tts.Communicate(text, voice, rate=rate)
    await c.save(out)

async def main():
    cfg = json.load(open(os.path.join(HERE, 'narration.json'), encoding='utf-8'))
    os.makedirs(os.path.join(BUILD, 'voice'), exist_ok=True)
    timing = {'scenes': []}
    for sc in cfg['scenes']:
        t = sc.get('lead', 0.5)
        lines = []
        for i, text in enumerate(sc['lines']):
            wav = os.path.join(BUILD, 'voice', f"{sc['id']}-{i:02d}.mp3")
            await say(text, wav, cfg['voice'], cfg['rate'])
            d = duration(wav)
            lines.append({'text': text, 'file': wav, 'start': round(t, 3), 'dur': round(d, 3)})
            t += d + cfg['gap']
        t += sc.get('tail', 0.5) - cfg['gap']
        timing['scenes'].append({'id': sc['id'], 'title': sc['title'], 'dur': round(t, 3), 'lines': lines})
    json.dump(timing, open(os.path.join(BUILD, 'timing.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    total = sum(s['dur'] for s in timing['scenes'])
    print(f"{len(timing['scenes'])} scenes, {total:.1f}s")
    for s in timing['scenes']:
        print(f"  {s['id']:12s} {s['dur']:6.1f}s")

asyncio.run(main())
