# Optional usage reports

Usage reports help the maintainers understand reliability and performance. They are **off** until you turn on **Share usage reports** in **Settings → General → Help improve Capsule**.

| Reports contain | Reports never contain |
| --- | --- |
| A random installation identifier | Prompts, replies, code, titles or paths |
| App version and operating system | Account names or credentials |
| App starts and daily activity | Raw error text, transcripts, or token and cost figures |
| Kind of agent, route, run result and duration | Other apps' processes |
| Capsule's own CPU and memory use, at most every ten minutes | Clicks or screen recordings |

Reports go over HTTPS to the maintainers' analytics service in the US. That service sees your network address. Location lookup and personal profiles are off for these events.

Turning the switch off stops collection, discards waiting reports and deletes the identifier. If you turn it on again, you get a new one. Reports that were already received are not deleted automatically. See [Privacy](../../PRIVACY.md).

Unsent reports stay in memory and are lost when Capsule closes. A paired browser cannot change this setting.

The **Usage** and **Diagnostics** pages work without reports and describe only your computer.
