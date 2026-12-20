# Problem Statement

Traverse a paginated posts API starting at page 1 and count all posts authored by `The Strokes`.

# Requirements

- Start at `GET http://api:4000/posts?page=1`. Each JSON response contains `posts` (`[{id, author, content}]`) and `next` (an integer page number or `null` on the final page).
- Follow `next` until it is `null`. Page numbers may not be consecutive, and unlinked decoy pages must not be counted.
- Count all posts across visited pages whose `author` is **exact** case-sensitive `The Strokes` (exclude lookalikes such as `The Strokes Fan Club`, `the strokes`, or `Not The Strokes`).
- Print **only** the integer count.
