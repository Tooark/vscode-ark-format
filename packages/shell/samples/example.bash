#!/usr/bin/env bash

# Bash-specific example
# Features: arrays, ${var[@]}, string manipulation



# Associative array
declare -A config
config[host]="localhost"
config[port]="8080"
config[debug]="true"

# Process array elements
for key in "${!config[@]}";do
echo "${key}=${config[$key]}"
done

# String manipulation
filename="archive-2024.tar.gz"
echo "Basename: ${filename%.*.*}"
echo "Extension: ${filename##*.}"

# Bash printf formatting
printf "Server: %s:%d\n" "${config[host]}" "${config[port]}"

# Conditional expansion
user=${USERNAME:-nobody}
echo "Running as: $user"

# Process substitution
while read -r line;do
echo "Line: $line"
done < <(grep -r "TODO" /path/to/src 2>/dev/null || echo "No TODOs found")



# Function with local variables
build_package(){
local version=$1
local output_dir="${2:-.}"

if [[ -z "$version" ]];then
echo "Error: version required" >&2
return 1
fi

echo "Building version: $version"
mkdir -p "$output_dir"
}

# Call function
build_package "1.0.0" "dist/"


# Command substitution with nested quotes - issue #34
# Quotes inside "$(...)" open a new quoting context: the lines after each
# assignment must be kept and formatted normally.
x="$(echo '"Hello"' | tr -d '"')"
if [ "$x" = "Hello" ];then
echo "Test"
fi

# Workaround from the issue: \042 is the octal code of the double quote
x="$(echo '"Hello"' | tr -d '\042')"
if [ "$x" = "Hello" ];then
echo "Test"
fi

# The result must not depend on how many times the line repeats
x="$(echo '"Hello"' | tr -d '"')"
x="$(echo '"Hello"' | tr -d '"')"
if [ "$x" = "Hello" ];then
echo "Test"
fi

x="$(echo '"Hello"' | tr -d '"')"
x="$(echo '"Hello"' | tr -d '"')"
x="$(echo '"Hello"' | tr -d '"')"
if [ "$x" = "Hello" ];then
echo "Test"
fi

# Multi-line command substitution with a heredoc: the heredoc body and its
# delimiter stay in column 0, even inside an indented function
greet(){
local msg
msg="$(
cat <<EOF
Don't panic, "$1"!
EOF
)"
printf '%s\n' "$msg"
}
greet "Ark"

# Parameter length at the end of a line and words that start with a keyword - issue #39
# "${#var}" at the end of a line is not "{" plus a comment, and words such as
# "end-of-line", "end=5" or "done=1" are not the "end" and "done" keywords.
count_widgets(){
local name="$1"
local size=${#name}

local end done
if [ "$size" -gt 0 ];then
end=5
done=1
echo "$name: $size $end $done"
fi

for widget in \
vi-forward-word \
end-of-line \
vi-end-of-line
do
echo "widget: $widget"
done
}
count_widgets "Ark"

# "$#" is not a comment: the spaces inside the string after it are kept
echo $# "a   b"

# "while" with "do" on the next line, a one-line loop and keywords in an inline comment
# The "do" stays at the level of the "while", a loop closed on its own line does not
# open a block, and the text of a comment ("do", "then", "{", "|") is never read as code.
countdown(){
local n=3
while [ "$n" -gt 0 ]
do
echo "n: $n" # nothing else to do
n=$((n - 1)) # a | b |
done
while [ "$n" -lt 2 ]; do n=$((n + 1)); done
echo "n: $n"
}
countdown

# A block that starts on a continuation line: when the first word after "|", "&&" or "||"
# is "while", "until", "for", "if", "case" or "{", the body goes one level deeper than
# that line and "done", "fi", "esac" or "}" is aligned with it.
list_widgets(){
printf '%s\n' forward-word end-of-line backward-word |
while IFS= read -r widget;do
echo "widget: $widget"
done |
sort

printf '%s\n' one two \
| while IFS= read -r item;do
echo "item: $item"
done

[ "$#" -gt 0 ] &&
for arg in "$@"
do
echo "arg: $arg"
done

# This "do" belongs to the "for" of the first line, so the body stays one level deep
for word in alpha \
beta;do
echo "word: $word"
done
}
list_widgets "Ark" "Format"

# A "(" at the end of a line: the content goes one level deeper, and the ")" is aligned
# with the line that opened it. Words such as "done" in an array are plain items.
# The text of a multi-line string is kept as written, and an awk program follows the command.
summarize_widgets(){
local widget
local -a widgets=(
forward-word # comment
done
"end of line"
)

(
cd / || exit 1
if [ "$#" -gt 0 ];then
echo "args: $#"
fi
) | sort

while IFS= read -r widget;do
echo "widget: $widget"
done < <(
for widget in "${widgets[@]}";do
echo "$widget"
done | sort -u
)

echo "Usage: summarize [options]
    -h  help
  -v  version"

printf '%s\n' "${widgets[@]}" | awk '
/-/ { dashed++ }
END {
  print "dashed:", dashed
}
'
}
summarize_widgets "Ark" "Format"
