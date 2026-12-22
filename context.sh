#!/bin/sh
#
# What a session this module started runs at its start and before each model
# call, to be told where it is: its place, the modules on its kehikko and the
# skills loaded for it (see context.ts).
#
#   /bin/sh context.sh <SessionStart|PreInvocation>
#
# It is one of the hooks this module gives an Antigravity session in its own
# folder (`.agents/hooks.json`; the folder is a workspace root of the session,
# `--add-dir`), beside `kehikot/token`, `kehikot/stable`, `kehikot/origin` and
# `kehikot/registration`, which this module wrote there 0600 for this one
# session. What a SessionStart or PreInvocation hook prints as `injectSteps`
# is added to the conversation; a `systemMessage` step "persists in the
# conversation trajectory across turns" (the CLI's own hooks reference). That
# is the whole point of it, so unlike tell.sh this one prints what this
# module's own server answers — only when it is that answer — and `{}`
# otherwise, which changes nothing.
#
#   - Send only the conversation id and explicit decision commands. Ordinary
#     prompts, workspace paths and transcript details stay with the CLI.
#   - The token goes to curl on a pipe, never on a command line.
#   - It speaks only to this computer: the origin is checked to be loopback,
#     and no proxy is used.
#   - It never holds the session up for long and never fails it: four seconds
#     at most, every outcome is exit 0.

event=${1-}
nothing() {
  printf '%s\n' '{}'
  exit 0
}
case $event in SessionStart | PreInvocation) ;; *) nothing ;; esac

here=$(/usr/bin/dirname "$0")/kehikot
token=$(/bin/cat "$here/token" 2>/dev/null)
origin=$(/bin/cat "$here/origin" 2>/dev/null)
case $token in '' | *[!A-Za-z0-9_-]*) nothing ;; esac
[ ${#token} -le 64 ] || nothing
# Kehikot's launch key (protocol 2.148.0), which the module's doors ask of every write: in this session's
# environment when Kehikot started it, checked for its spelling, and sent on curl's config pipe, never argv.
launch=${KEHIKOT_LAUNCH_SECRET-}
case $launch in *[!A-Za-z0-9_-]*) launch= ;; esac
launched=
[ -z "$launch" ] || launched="header = \"authorization: Bearer $launch\""
keyed() { printf 'header = "x-module-ticket: %s"\n%s\n' "$1" "$launched"; }

curl=/usr/bin/curl
sed=/usr/bin/sed
[ -x "$curl" ] && [ -x "$sed" ] || nothing

# The hook's input is one JSON object. Inside its strings a quote is escaped, so a quoted
# key followed by a colon is only ever a real key (the prompt cannot fake one).
input=$(/usr/bin/head -c 262144 2>/dev/null | /usr/bin/tr -d '\n\r')
session=$(printf '%s' "$input" | "$sed" -n 's/.*"conversationId" *: *"\([0-9a-f-]\{36\}\)".*/\1/p')
case $session in '' | *[!0-9a-f-]*) nothing ;; esac

# Decode only possible commands, and send just the two fields the door needs.
# A note quoting a reply, a subagent hook or incomplete JSON cannot supply one.
decision=
if [ "$event" = PreInvocation ]; then
  case $input in
    *'"reply '*|*'"cancel '*|*'"supersede '*)
      decision=$(printf '%s' "$input" | /usr/bin/perl -T -MJSON::PP -e '
        my $hook = decode_json(<STDIN>);
        exit if exists $hook->{agent_id} || exists $hook->{agentId} || exists $hook->{subagentId} || $hook->{conversationId} ne $ARGV[0];
        my $code = qr/(?:[0-9a-f]{8}(?:-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})?|legacy-[0-9]{1,16})/;
        my $text = $hook->{lastUserInput};
        exit if ref($text) || $text !~ /\A(?:reply $code \s*\S.*|cancel $code|supersede $code $code)\s*\z/s;
        print encode_json({ conversationId => $ARGV[0], prompt => $text });
      ' "$session" 2>/dev/null)
      ;;
  esac
fi

ask() {
  case $1 in http://127.0.0.1:[0-9]*) ;; *) return 1 ;; esac
  if [ -n "$decision" ]; then
    printf '%s' "$decision" | {
      keyed "$token" |
        "$curl" -q --config - --silent --fail --max-time 4 --connect-timeout 1 --noproxy '*' \
          --header 'content-type: application/json' --data-binary @/dev/fd/3 \
          --request POST "$1/api/context?event=$event&session=$session" 2>/dev/null
    } 3<&0
    return $?
  fi
  keyed "$token" |
    "$curl" -q --config - --silent --fail --max-time 4 --connect-timeout 1 --noproxy '*' \
      --request POST "$1/api/context?event=$event&session=$session" 2>/dev/null
}

# Kehikot's stable address for this module first (`kehikot/stable`, the host's `/m/<this module>`, which
# follows it to whatever port it bound), then the origin it served on, then what its registration says
# now: the module may have moved to another port since this session started. An answer with nothing in
# it is an answer.
stable=$(/bin/cat "$here/stable" 2>/dev/null)
said=
asked=1
[ -n "$stable" ] && said=$(ask "$stable") && asked=0
if [ "$asked" -ne 0 ]; then
  said=$(ask "$origin")
  asked=$?
fi
if [ "$asked" -ne 0 ] && [ -f "$here/registration" ]; then
  reg=$(/bin/cat "$here/registration" 2>/dev/null)
  if [ -f "$reg" ]; then
    url=$("$sed" -n 's/.*"url"[[:space:]]*:[[:space:]]*"\(http:\/\/127\.0\.0\.1:[0-9]*\)".*/\1/p' "$reg" | /usr/bin/head -n 1)
    [ -n "$url" ] && [ "$url" != "$origin" ] && said=$(ask "$url")
  fi
fi

case $said in '{"injectSteps":'*) printf '%s\n' "$said" ;; *) nothing ;; esac
exit 0
