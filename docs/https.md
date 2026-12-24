# Domain und HTTPS

In Solva liegen die Mails deiner Kunden. Im Internet gehört es deshalb hinter HTTPS. Welcher Weg zu dir passt, hängt davon ab, was auf deinem Server schon läuft.

| Deine Lage                               | Der passende Weg                              |
| ---------------------------------------- | --------------------------------------------- |
| Auf dem Server läuft noch kein Webserver | [Mitgeliefertes Caddy](#mitgeliefertes-caddy) |
| Mailcow läuft auf demselben Server       | [Neben Mailcow](#neben-mailcow)               |
| Du hast schon einen Webserver            | [Eigener Webserver](#eigener-webserver)       |
| Du willst nichts nach außen öffnen       | [SSH-Tunnel](#ssh-tunnel)                     |

Für die ersten drei Wege brauchst du eine Domain wie `support.example.com` mit einem A- oder AAAA-Eintrag auf deinen Server. Das [Installationsskript](installation.md#mit-dem-installationsskript) erkennt, welcher Weg passt, und richtet ihn ein.

## Mitgeliefertes Caddy

Caddy läuft als zweiter Container mit, holt das Zertifikat und erneuert es. Die Ports 80 und 443 müssen frei sein.

```sh
sudo bash /opt/solva/install.sh --domain support.example.com
```

Von Hand trägst du das in die [`.env`](env.md) ein und startest mit `docker compose up -d`:

```ini
DOMAIN=support.example.com
COMPOSE_PROFILES=caddy
PUBLIC_URL=https://support.example.com
TRUST_PROXY=true
```

## Neben Mailcow

Mailcow bringt sein eigenes Nginx mit und belegt die Ports 80 und 443. Dieses Nginx kann Solva unter einer zweiten Domain ausliefern.

```sh
sudo bash /opt/solva/install.sh --domain support.example.com --proxy mailcow
```

Das Skript ändert dabei zwei Dinge an Mailcow. Es legt `data/conf/nginx/solva.conf` an und prüft sie, bevor Nginx sie lädt. Lehnt Nginx sie ab, nimmt es die Datei wieder heraus. Danach trägt es die Domain unter `ADDITIONAL_SAN` in die `mailcow.conf` ein, damit Mailcow das Zertifikat erweitert. Der alte Stand bleibt als `mailcow.conf.vor-solva` liegen. Updates von Mailcow lassen beides unberührt.

### Von Hand

1. Trag das in die [`.env`](env.md) von Solva ein und starte es mit `docker compose up -d`:

   ```ini
   PUBLIC_URL=https://support.example.com
   TRUST_PROXY=true
   COMPOSE_FILE=compose.yaml:docker/mailcow.yml
   MAILCOW_NETWORK=mailcowdockerized_mailcow-network
   ```

2. Kopier die Vorlage zu Mailcow, trag deine Domain ein und lass Nginx sie prüfen:

   ```sh
   cd /opt/mailcow-dockerized
   sed 's/support.example.com/support.deine-domain.de/' /opt/solva/docker/mailcow-nginx.conf > data/conf/nginx/solva.conf
   docker compose exec nginx-mailcow nginx -t
   docker compose exec nginx-mailcow nginx -s reload
   ```

3. Ergänze die Domain in der `mailcow.conf`. Mehrere Namen trennst du mit Komma, ohne Leerzeichen:

   ```ini
   ADDITIONAL_SAN=support.example.com
   ```

4. Starte den Dienst neu, der die Zertifikate holt:

   ```sh
   docker compose up -d acme-mailcow
   ```

Hast du die Namen im Zertifikat schon in der Oberfläche von Mailcow gesetzt, gilt der Eintrag dort und nicht der aus der `mailcow.conf`. Ergänze die Domain dann unter **System › Konfiguration › Services › ACME**.

Hält Solva an, läuft Mailcow normal weiter. Nur `support.example.com` antwortet dann mit einem Fehler.

## Eigener Webserver

Leite deine Domain auf `http://127.0.0.1:3000` weiter und trag das in die [`.env`](env.md) ein:

```ini
PUBLIC_URL=https://support.example.com
TRUST_PROXY=true
```

Dein Webserver muss den Hostnamen, die Adresse des Besuchers und das Protokoll weitergeben. In diesen Beispielen ist das schon drin.

### Caddy

```
support.example.com {
	reverse_proxy 127.0.0.1:3000
}
```

### Nginx

```nginx
server {
  listen 443 ssl;
  listen [::]:443 ssl;
  server_name support.example.com;

  ssl_certificate /etc/letsencrypt/live/support.example.com/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/support.example.com/privkey.pem;

  client_max_body_size 50m;

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 1h;
  }
}
```

### Apache

Du brauchst die Module `ssl`, `proxy`, `proxy_http` und `headers`.

```apache
<VirtualHost *:443>
  ServerName support.example.com

  SSLEngine on
  SSLCertificateFile /etc/letsencrypt/live/support.example.com/fullchain.pem
  SSLCertificateKeyFile /etc/letsencrypt/live/support.example.com/privkey.pem

  ProxyPreserveHost On
  RequestHeader set X-Forwarded-Proto "https"
  ProxyPass / http://127.0.0.1:3000/ flushpackets=on
  ProxyPassReverse / http://127.0.0.1:3000/
</VirtualHost>
```

### Traefik, Nginx Proxy Manager und andere in Docker

Läuft dein Webserver selbst in einem Container, erreicht er `127.0.0.1` des Servers nicht. Bring beide in ein gemeinsames Netz. Heißt das Netz deines Webservers `proxy`, legst du neben die `compose.yaml` eine `compose.override.yaml`:

```yaml
services:
  solva:
    networks:
      - default
      - proxy

networks:
  proxy:
    external: true
```

Nach `docker compose up -d` leitest du die Domain auf `http://solva:3000` weiter.

## SSH-Tunnel

Ohne Domain ist Solva nur auf dem Server selbst offen. Von deinem Rechner aus holst du es dir über SSH:

```sh
ssh -L 3000:127.0.0.1:3000 emi@dein-server
```

Solange das Fenster offen ist, erreichst du Solva unter `http://127.0.0.1:3000`. Das geht auch mit dem Terminal von Windows.

## Prüfen, ob es klappt

```sh
curl https://support.example.com/healthz
```

Kommt `{"ok":true}` zurück, ist die Verbindung in Ordnung.

| Was passiert                                            | Woran es liegt                                                                                                                                                                              |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Große Anhänge brechen mit Fehler 413 ab                 | Heb in Nginx `client_max_body_size` an, dazu bei Bedarf `MAX_UPLOAD_MB` in der [`.env`](env.md).                                                                                            |
| Fehler 502                                              | Solva läuft nicht oder dein Webserver erreicht es nicht. `sudo solva status` zeigt den Zustand.                                                                                             |
| Der Browser warnt vor dem Zertifikat                    | Die Domain zeigt noch nicht auf den Server, oder Port 80 ist von außen zu. Bei Mailcow dauert es nach dem Eintragen ein paar Minuten, den Verlauf zeigt `docker compose logs acme-mailcow`. |
| „Zu viele Versuche“, obwohl du dich nicht vertippt hast | `TRUST_PROXY` steht auf `false`. Solva hält dann alle Besucher für denselben.                                                                                                               |
