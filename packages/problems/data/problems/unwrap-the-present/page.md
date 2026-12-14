# Problem Statement

It's your birthday! 🎂 And Grandma has discovered computers.

Last week the intern helped her "send a file the way computer people do", and he did a very thorough job. This morning your birthday present landed in `/home` as `present.tar.gz`. No ribbon. No bow. Just a tarball, lovingly gzipped by a woman who still prints out her emails.

You can't hurt her feelings, so you're going to open it properly. And since she raised you right, you'll also clean up the wrapping paper afterwards instead of leaving it lying around `/home` for the next three years.

Unpack the archive in your live terminal, then click **Evaluate Environment** to grade your work.

# Instructions

1. Extract `/home/present.tar.gz` directly into `/home`, keeping the paths exactly as they are stored in the archive (for example, `box/note.txt` ends up at `/home/box/note.txt`).
2. The present contains nested folders and hidden files (names starting with `.`). Unwrap **everything**.
3. Delete `/home/present.tar.gz` once it's unwrapped—along with any intermediate archive file (like `present.tar`) if you created one.
4. Leave pre-existing files in `/home` (`wishlist.txt` and `thank-you-note-draft.txt`) completely untouched.

# Verification Checklist

Before clicking **Evaluate Environment**, inspect `/home`:

- `ls -la /home`
- `find /home -maxdepth 4`
