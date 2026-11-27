# my_app — 직접 만드는 Flask 앱 / a Flask app of your own

이 폴더에서 app.py를 새로 만들어 실행해 봅니다 (실습 페이지의 my_app 예제).
Create app.py in this folder and run it (the my_app example of the lab page).

    cp ../madang_web/madang.sql . && sqlite3 madang.db < madang.sql
    nano app.py          # 또는 페이지의 ▶ 단계가 만들어 주는 app.py / or the app.py a ▶ step writes
    web start app.py     # 저장할 때마다 저절로 다시 시작 / restarts by itself on every save
