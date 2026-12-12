export TERM=xterm-256color
export LANG=C.UTF-8
# Korea Standard Time without tzdata (POSIX TZ string)
export TZ=KST-9
export EDITOR=nano
# PostgreSQL (the GIS examples): where the server keeps its data (pg start
# makes it), and the database psql opens when it is not told one
export PGDATA=$HOME/pgdata
export PGDATABASE=madang
# The serial terminal on the web page is 100x30 (js/lab.js).
case "$(tty)" in /dev/ttyS*) stty rows 30 cols 100 ;; esac

alias ll='ls -l'
if [ "$(id -u)" = 0 ]; then
	PS1='flask-lab:\w# '
else
	PS1='student@flask-lab:\w\$ '
fi
export PS1
cd "$HOME"
# lab.dir=<dir> on the kernel command line: the page's start directory
dir=$(sed -n 's/.*lab\.dir=\([^ ]*\).*/\1/p' /proc/cmdline)
[ -n "$dir" ] && [ -d "$HOME/$dir" ] && cd "$HOME/$dir"
unset dir
# Fetch the Flask zip (9p) in the background while the reader looks around,
# so the first "web start" does not wait for the network.
[ -e /opt/py/flask.zip ] && (cat /opt/py/flask.zip > /dev/null 2>&1 &)
# js/lab.js waits for "Lab -- " to know the shell is up.
printf '\n  Flask Lab -- %s · SQLite %s   %s\n\n' "$(python3 -V)" "$(sqlite3 --version | cut -d' ' -f1)" "$(pwd)"
