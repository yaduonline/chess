# Opening book (D66)

`web/book-data.js` counts which moves people play in the first 14 plies,
by the mover's Lichess rating band (800 to 2400 in steps of 200), from
rated blitz, rapid and classical games in the Lichess database
(database.lichess.org, CC0). `web/book.js` reads it.

Rebuild (about an hour on 4 cores for 4M games; nothing is committed but
the packed file):

```
curl -sS https://database.lichess.org/standard/lichess_db_standard_rated_2026-11.pgn.zst \
  | zstd -dc | node --max-old-space-size=8000 tools/book/count.js 4000000 > counts.json
MONTH=2026-11 node tools/book/pack.js counts.json > web/book-data.js
```

`pack.js` keeps positions with at least `MIN_POS` games and, in each, the
moves at least `MIN_SHARE` of some band's players chose. Raise them if
the file grows past ~1 MB.

Check it against a different month (held out):

```
curl -sS https://database.lichess.org/standard/lichess_db_standard_rated_2026-10.pgn.zst \
  | zstd -dc | head -c 60000000 > held.pgn
node tools/book/eval.js held.pgn 2000 --maia
```

It prints, for positions in and out of the book and before and after
ply 10, how often each prior's top move is the one the person played and
the mean log-likelihood of that move (book, Maia-2, and the search
softmax the opponent used before D66).
