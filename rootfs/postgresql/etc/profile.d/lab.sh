export TERM=xterm-256color
export LANG=C.UTF-8
# Korea Standard Time without tzdata (POSIX TZ string)
export TZ=KST-9
export EDITOR=nano
# PostgreSQL: where the server keeps its data (pg start makes it), and the
# database psql opens when it is not told one
export PGDATA=$HOME/pgdata
export PGDATABASE=madang
# The serial terminal on the web page is 100x30 (js/lab.js).
case "$(tty)" in /dev/ttyS*) stty rows 30 cols 100 ;; esac

alias ll='ls -l'
if [ "$(id -u)" = 0 ]; then
	PS1='pgsql-lab:\w# '
else
	PS1='student@pgsql-lab:\w\$ '
fi
export PS1
cd "$HOME"
# lab.dir=<dir> on the kernel command line: the page's start directory
dir=$(sed -n 's/.*lab\.dir=\([^ ]*\).*/\1/p' /proc/cmdline)
[ -n "$dir" ] && [ -d "$HOME/$dir" ] && cd "$HOME/$dir"
unset dir
# js/lab.js waits for "Lab -- " to know the shell is up.
printf '\n  PostgreSQL Lab -- PostgreSQL %s   %s\n\n' "$(postgres --version | cut -d' ' -f3)" "$(pwd)"
