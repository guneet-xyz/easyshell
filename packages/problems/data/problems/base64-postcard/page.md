# Problem Statement

You have a pen pal! His name is Gerald, he travels the world, and he sends you a postcard from every city he visits. How charming. How old-fashioned.

Except Gerald is a backend engineer, and he refuses to send anything over the wire that isn't base64-encoded "for transport safety". The postcard is paper. It arrives by plane. The mail carrier does not care about transport safety. Gerald does not care that the mail carrier does not care.

So every postcard looks like a cat walked across a keyboard, and today's has just been scanned into `/home/postcard.txt`. Time to find out where Gerald is and what he's eaten.

Decode the postcard in your live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. `/home/postcard.txt` contains a multi-line wrapped Base64-encoded message.
2. Decode `/home/postcard.txt` and save the exact original message (including blank lines, line breaks, and UTF-8 emoji) to `/home/decoded.txt` (i.e. `decoded.txt` in `/home`).
3. Leave `/home/postcard.txt` untouched.

# Verification Checklist

Before clicking **Evaluate Environment**, read Gerald's postcard:

- `cat /home/decoded.txt`
