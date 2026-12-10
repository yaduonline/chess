import sys, json, numpy as np
from multiprocessing import Pool
PT = {'p':0,'n':1,'b':2,'r':3,'q':4,'k':5}
def feat(line):
    try:
        d = json.loads(line)
    except Exception:
        return None
    ev = max(d['evals'], key=lambda e: e.get('depth', 0))
    if ev.get('depth', 0) < 20: return None
    pv = ev['pvs'][0]
    if 'cp' not in pv: return None
    cp = pv['cp']
    parts = d['fen'].split()
    board, stm = parts[0], parts[1]
    occ = {}
    sqs = []
    r = 7
    for row in board.split('/'):
        f = 0
        for ch in row:
            if ch.isdigit(): f += int(ch)
            else:
                sq = r*8+f; occ[sq] = ch; sqs.append((sq, ch)); f += 1
        r -= 1
    mv = pv.get('line', '').split(' ')[0]
    if len(mv) >= 4:
        to = (int(mv[3])-1)*8 + (ord(mv[2])-97)
        fr = (int(mv[1])-1)*8 + (ord(mv[0])-97)
        if to in occ: return None  # best move captures: not a quiet position
        if fr in occ and occ[fr] in 'pP' and (to - fr) % 8 != 0: return None  # en passant
        if len(mv) == 5: return None
    if len(sqs) > 32: return None
    w = stm == 'w'
    a = []; b = []
    for sq, ch in sqs:
        white = ch.isupper(); t = PT[ch.lower()]
        # stm perspective
        rel = 0 if white == w else 1
        s1 = sq if w else sq ^ 56
        a.append((rel*6+t)*64 + s1)
        rel2 = 1 - rel
        s2 = sq ^ 56 if w else sq
        b.append((rel2*6+t)*64 + s2)
    a += [768]*(32-len(a)); b += [768]*(32-len(b))
    y = cp if w else -cp
    y = max(-3000, min(3000, y))
    return a, b, y
if __name__ == '__main__':
    src, out = sys.argv[1], sys.argv[2]
    M = 12000000
    A=np.empty((M,32),dtype=np.uint16); B=np.empty((M,32),dtype=np.uint16); Y=np.empty(M,dtype=np.float32); n=0
    with open(src) as fh, Pool(3) as p:
        for res in p.imap(feat, fh, chunksize=4000):
            if res is None: continue
            A[n]=res[0]; B[n]=res[1]; Y[n]=res[2]; n+=1
    A=A[:n]; B=B[:n]; Y=Y[:n]
    np.savez(out, a=A, b=B, y=Y)
    print(len(Y), float(np.mean(np.abs(Y))))
