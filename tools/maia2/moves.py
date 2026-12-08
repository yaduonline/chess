# Maia-2's 1880-move vocabulary, in the order of maia2.utils.get_all_possible_moves
# (a queen and a knight on each square of an empty board, python-chess order,
# then white promotions). Usage: python3 moves.py > moves.json   (pip install chess)
import chess, json
def gen():
    allm=[]
    for rank in range(8):
        for file in range(8):
            sq=chess.square(file,rank)
            for p in (chess.QUEEN, chess.KNIGHT):
                b=chess.Board(None); b.set_piece_at(sq, chess.Piece(p, chess.WHITE)); allm += [m.uci() for m in b.legal_moves]
    promos=[]
    for f in "abcdefgh":
        for pc in "qrbn": promos.append(f"{f}7{f}8{pc}")
        if f!="a":
            for pc in "qrbn": promos.append(f"{f}7{chr(ord(f)-1)}8{pc}")
        if f!="h":
            for pc in "qrbn": promos.append(f"{f}7{chr(ord(f)+1)}8{pc}")
    return allm+promos
import sys
mv=gen(); assert len(mv)==1880
json.dump(mv, sys.stdout)
