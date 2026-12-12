# OmniDock

OmniDock is a self-hosted Cloudflare operations workspace for email, R2 files, conversion delivery and visit analytics. One public repository contains the React application, Worker handlers, D1 migrations and public website.

The interface uses a light workstation palette, square components and grouped navigation. Email, file operations, Meta, LinkedIn, Google Ads, delivery logs and workspace access share the same shell.

The application receives and sends mail, syncs external mailboxes, manages files and searchable indexes, and delivers consented backend events through a durable D1 outbox and Cloudflare Queues. Provider acceptance is verified separately from local event receipt. The repository contains generic examples and public-safe demonstration screenshots.
