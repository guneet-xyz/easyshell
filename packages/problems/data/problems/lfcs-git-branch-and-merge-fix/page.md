# Problem Statement

In **`/srv/repo`**, merging **`feature/metrics`** into **`main`** stopped with conflicts in `config.env` and `app.sh`. Resolve both conflicts preserving both features, finish the merge commit on **`main`**, and create annotated tag **`v1.0.0`**.

# Requirements

- Resolve **`/srv/repo/config.env`** with zero conflict markers, keeping **`APP_NAME=inventory`**, **`LOG_LEVEL=info`**, **`CACHE_TTL=300`**, and **`METRICS_ENABLED=true`**.
- Resolve **`/srv/repo/app.sh`** with zero conflict markers and valid Bash syntax, keeping **`Starting inventory service`**, **`Cache layer initialized`**, and **`Metrics exporter enabled`**.
- Complete the 2-parent merge commit integrating **`feature/metrics`** onto branch **`main`**, leaving a clean working tree.
- Create an **annotated** Git tag **`v1.0.0`** (not a lightweight tag) pointing to the completed merge commit on **`main`**.
