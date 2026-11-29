import gzip
import pathlib
import shutil
import sqlite3


destination = pathlib.Path('dist/fixtures')
destination.mkdir(parents=True, exist_ok=True)
database = destination / 'muse-qa.sqlite'
with database.open('xb'):
    pass
with sqlite3.connect(database) as connection:
    connection.executescript('''
        CREATE TABLE songs(id INTEGER PRIMARY KEY,name TEXT,deleted_at TEXT,lang TEXT,filename TEXT,
            name_cap TEXT,name_full TEXT,album_name TEXT,duration_seconds INTEGER,accomp INTEGER,hot_score INTEGER);
        CREATE TABLE singers(id INTEGER PRIMARY KEY,name TEXT,deleted_at TEXT,area TEXT,type TEXT,hot_score INTEGER);
        CREATE TABLE song_singer_relations(song_id INTEGER,singer_id INTEGER);
        INSERT INTO singers VALUES(10,'MuseQA Singer',NULL,'内地','男歌手',100);
        INSERT INTO singers VALUES(12,'MuseQA Deleted','deleted','内地','男歌手',100);
        INSERT INTO singers VALUES(13,'MuseQA Other',NULL,'内地','女歌手',20);
        INSERT INTO songs VALUES(1000,'MuseQA Deleted','deleted','国语','deleted.ts','MQD','museqadeleted','QA',50,1,900);
        INSERT INTO song_singer_relations VALUES(1000,10);
        INSERT INTO song_singer_relations VALUES(1,12);
    ''')
    connection.executemany('INSERT INTO songs VALUES(?,?,?,?,?,?,?,?,?,?,?)', (
        (number, f'MuseQA {number:03} (HD)', None, '国语', f'test/{10000 + number}.ls.ts',
         'MQA', 'museqa', '合成测试目录', 50, 1, 200 - number)
        for number in range(1, 136)
    ))
    connection.executemany('INSERT INTO song_singer_relations VALUES(?,?)', (
        (number, 10 if number < 130 else 13) for number in range(1, 136)
    ))
with database.open('rb') as source, gzip.open(destination / 'muse-qa.sqlite.gz', 'xb') as output:
    shutil.copyfileobj(source, output)
(destination / 'muse-qa-invalid.sqlite').write_bytes(b'not a SQLite database')
