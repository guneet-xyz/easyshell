# Problem Statement

Your friend is a spy. Probably. Nobody has ever confirmed it, but they wear sunglasses indoors, call you "Agent", and once spent an entire dinner whispering because "the walls have ears".

This morning they sent you `/home/doll.tar.gz` with the message: _"Intel inside. Wrapped it in a few layers of security. Trust no one. Not even gzip."_

You unpack it. Inside is a `.tar.bz2`. Inside that is a gzipped `.zip`. Inside _that_ is a `.tar.xz.bz2`, and inside _that_... you get the idea. Ten layers deep sits `secret.txt`. Time to build a loop that peels every layer until `secret.txt` emerges.

Unpack the doll in your live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Start from `/home/doll.tar.gz`.
2. Keep unpacking layers until you reach `secret.txt`, and make sure the unpacked file is saved at `/home/secret.txt` with its exact original contents.
3. Determine how each layer is packed from the **end** of its filename:
   - `.tar`: a tar archive containing the next layer.
   - `.zip`: a zip archive containing the next layer.
   - `.gz`, `.bz2`, or `.xz`: a single compressed file (`name.gz` decompresses to `name`).
   - `.tar.gz`, `.tar.bz2`, or `.tar.xz`: a compressed tar archive (unpack in one step, or decompress and untar on the next iteration).

   Only the **end** counts: `burn-after-reading.zip.gz` is a gzipped zip, and `eyes-only.tar.xz.bz2` is a bzip2-compressed `.tar.xz`.

4. Clean up intermediate archive layers as you go (or unpack inside a scratch directory like `/tmp/dolls` and copy `secret.txt` to `/home/secret.txt`) so no intermediate archive layers remain in `/home`.

# Verification Checklist

Before clicking **Evaluate Environment**, inspect `/home`:

- `cat /home/secret.txt`
- `ls -la /home`
