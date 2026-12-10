import sys, numpy as np, torch, torch.nn as nn, time, json, base64
torch.manual_seed(1)
H = int(sys.argv[3]) if len(sys.argv) > 3 else 128
EPOCHS = int(sys.argv[4]) if len(sys.argv) > 4 else 12
d = np.load(sys.argv[1])
A = torch.from_numpy(d['a'].astype(np.int64)); B = torch.from_numpy(d['b'].astype(np.int64)); Y = torch.from_numpy(d['y'])
N = len(Y); perm = torch.randperm(N); nval = min(50000, N // 50)
vi, ti = perm[:nval], perm[nval:]
class Net(nn.Module):
    def __init__(s):
        super().__init__()
        s.ft = nn.EmbeddingBag(769, H, mode='sum', padding_idx=768)
        s.b1 = nn.Parameter(torch.zeros(H))
        s.out = nn.Linear(2 * H, 1)
        with torch.no_grad(): s.ft.weight.mul_(0.1); s.ft.weight[768].zero_()
    def forward(s, a, b):
        x = torch.clamp(s.ft(a) + s.b1, 0, 1) ** 2
        y = torch.clamp(s.ft(b) + s.b1, 0, 1) ** 2
        return s.out(torch.cat([x, y], 1)).squeeze(1)
net = Net()
opt = torch.optim.Adam(net.parameters(), lr=1e-3)
BS = 16384
steps = EPOCHS * (len(ti) // BS)
sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, steps, eta_min=2e-5)
K = 400.0
def loss_of(a, b, y):
    p = net(a, b)
    return torch.mean((torch.sigmoid(p) - torch.sigmoid(y / K)) ** 2), p
for ep in range(EPOCHS):
    t0 = time.time(); order = ti[torch.randperm(len(ti))]; tot = 0; n = 0
    net.train()
    for k in range(0, len(order) - BS + 1, BS):
        idx = order[k:k + BS]
        l, _ = loss_of(A[idx], B[idx], Y[idx])
        opt.zero_grad(); l.backward(); opt.step(); sched.step()
        tot += l.item(); n += 1
    net.eval()
    with torch.no_grad():
        vl, vp = loss_of(A[vi], B[vi], Y[vi])
        mae = torch.mean(torch.abs(torch.clamp(vp * K, -1500, 1500) - torch.clamp(Y[vi], -1500, 1500))).item()
    print(f'epoch {ep} train {tot/n:.5f} val {vl.item():.5f} mae_cp {mae:.1f} {time.time()-t0:.0f}s', flush=True)
    torch.save(net.state_dict(), sys.argv[2] + '.pt')
# export: W1/b1 as int16 at scale QA, W2/b2 float32 (scaled to cp)
QA = 1024
W1 = net.ft.weight.detach().numpy()[:768]; b1 = net.b1.detach().numpy()
print('W1 range', W1.min(), W1.max(), 'b1 range', b1.min(), b1.max())
w1q = np.clip(np.round(W1 * QA), -32767, 32767).astype('<i2')
b1q = np.clip(np.round(b1 * QA), -32767, 32767).astype('<i2')
W2 = (net.out.weight.detach().numpy()[0] * K).astype('<f4'); b2 = np.array([net.out.bias.item() * K], dtype='<f4')
blob = w1q.tobytes() + b1q.tobytes() + W2.tobytes() + b2.tobytes()
open(sys.argv[2] + '.bin', 'wb').write(blob)
json.dump({'H': H, 'QA': QA, 'bytes': len(blob)}, open(sys.argv[2] + '.json', 'w'))
print('exported', len(blob))
