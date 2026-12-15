# Nginx Proxy Manager (host `proxy`)

Back up first, every time: `deploy/npm/backup.sh` (on `proxy`, as root).

Proxy host `obelisk.nullsect0r.dev` → `http://<VM 120 tailscale IPv4>:8443`: Websockets on, Block Common
Exploits on, Let's Encrypt (HTTP challenge, like the other hosts), Force SSL, HTTP/2, HSTS. Advanced:

```nginx
proxy_buffering off;
proxy_request_buffering off;
client_max_body_size 50M;
proxy_read_timeout 3600s;
proxy_send_timeout 3600s;
```

Obelisk trusts `X-Forwarded-*` only from `OBELISK_TRUSTED_PROXIES` (the proxy's tailscale IP).
Rollback: delete this proxy host, or restore the tarball (`tar xzf … -C /root/Proxy`, restart NPM).
