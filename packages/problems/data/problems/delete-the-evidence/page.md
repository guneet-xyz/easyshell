# Problem Statement

Remove every post authored by `Melon Usk` from the local API while leaving all other posts intact.

# Requirements

- Query `GET http://api:4000/posts`, which returns a JSON array of objects containing `id`, `author`, and `content`.
- For every post whose `author` is **exact** case-sensitive `Melon Usk`, send `DELETE http://api:4000/posts/<id>` (no authentication required).
- Do not delete posts by similar authors (such as `Melon Usk Fan Club`, `melon usk`, or `Melon`) or posts that only mention `Melon Usk` in `content`.
- If no matching posts exist, delete nothing.

# Notes

- Grading verifies the live API server state directly; deletions are permanent.
