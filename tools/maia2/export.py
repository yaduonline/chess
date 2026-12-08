# Export Maia-2 rapid weights from ONNX into Guava Chess's int8 format.
# Usage: python3 export.py maia2_rapid.onnx moves.json ../../web/maia/maia2-rapid.q8.bin
# Needs: pip install onnx numpy. See README.md for where the ONNX file comes from.
import sys, json, struct, numpy as np, onnx
from onnx import numpy_helper
src, moves_path, out = sys.argv[1], sys.argv[2], sys.argv[3]
m = onnx.load(src)
W = {t.name: numpy_helper.to_array(t).astype(np.float32) for t in m.graph.initializer}
convs = [n for n in m.graph.node if n.op_type == 'Conv']
mats = [n for n in m.graph.node if n.op_type == 'MatMul' and n.input[1] in W]
tensors = []  # (name, array, kind) kind: 'q' row-quantised [out][in], 'f' float
def q(name, a): tensors.append((name, a.reshape(a.shape[0], -1), 'q'))
def f(name, a): tensors.append((name, a.reshape(-1), 'f'))
for i, n in enumerate(convs):
    q('conv%d.w' % i, W[n.input[1]]); f('conv%d.b' % i, W[n.input[2]])
mt = [W[n.input[1]].T for n in mats]  # MatMul weights are [in][out]; store [out][in]
q('patch.w', mt[0]); f('patch.b', W['to_patch_embedding.0.bias'])
f('patch.ln.w', W['to_patch_embedding.1.weight']); f('patch.ln.b', W['to_patch_embedding.1.bias'])
f('pos', W['pos_embedding']); f('elo', W['elo_embedding.weight'])
for L in range(2):
    base = 1 + L * 5
    p = 'transformer.elo_layers.%d.' % L
    f('l%d.an.w' % L, W[p + '0.norm.weight']); f('l%d.an.b' % L, W[p + '0.norm.bias'])
    q('l%d.qkv' % L, mt[base]); q('l%d.eloq' % L, mt[base + 1])
    q('l%d.out.w' % L, mt[base + 2]); f('l%d.out.b' % L, W[p + '0.to_out.0.bias'])
    f('l%d.fn.w' % L, W[p + '1.net.0.weight']); f('l%d.fn.b' % L, W[p + '1.net.0.bias'])
    q('l%d.ff1.w' % L, mt[base + 3]); f('l%d.ff1.b' % L, W[p + '1.net.1.bias'])
    q('l%d.ff2.w' % L, mt[base + 4]); f('l%d.ff2.b' % L, W[p + '1.net.4.bias'])
f('tn.w', W['transformer.norm.weight']); f('tn.b', W['transformer.norm.bias'])
f('ln.w', W['last_ln.weight']); f('ln.b', W['last_ln.bias'])
q('fc1.w', W['fc_1.weight']); f('fc1.b', W['fc_1.bias'])
q('fc31.w', W['fc_3_1.weight']); f('fc31.b', W['fc_3_1.bias'])
f('fc3.w', W['fc_3.weight']); f('fc3.b', W['fc_3.bias'])
assert len(mats) == 11, len(mats)
spec, blobs, off = [], [], 0
for name, a, kind in tensors:
    if kind == 'q':
        s = np.abs(a).max(axis=1) / 127.0; s[s == 0] = 1.0
        qa = np.clip(np.round(a / s[:, None]), -127, 127).astype(np.int8)
        sb = s.astype('<f4').tobytes(); spec.append({'name': name, 'kind': 'q', 'rows': a.shape[0], 'cols': a.shape[1], 'scale': off, 'data': off + len(sb)})
        b = sb + qa.tobytes()
    else:
        b = a.astype('<f4').tobytes(); spec.append({'name': name, 'kind': 'f', 'len': a.size, 'data': off})
    pad = (-len(b)) % 4
    blobs.append(b + b'\0' * pad); off += len(b) + pad
head = json.dumps({'format': 'guava-maia2-q8', 'version': 1, 'model': 'maia2-rapid', 'source': 'Maia-2 rapid (MIT, CSSLab), weights from ONNX export in npm maia2-js 1.0.3', 'moves': json.load(open(moves_path)), 'tensors': spec}, separators=(',', ':')).encode()
head += b' ' * ((-len(head)) % 4)
with open(out, 'wb') as fh:
    fh.write(b'GMQ8'); fh.write(struct.pack('<I', len(head))); fh.write(head)
    for b in blobs: fh.write(b)
print('wrote', out, 8 + len(head) + off, 'bytes')
