## Edit the production .env
ssh root@200.234.45.233
## nano /var/www/aibus-api/.env
systemctl restart aibus-api
## curl -fsS https://api.aibus.store/health/ready


## Deploy newly published code
Push your changes to main in the GitHub repository, then run this on the VPS:
## ---> /var/www/aibus-api/deploy-main

/var/www/aibus-api/deploy-main

The script fetches main, builds a separate release, checks Prisma migration status, and restarts only aibus-api. If the new release fails its readiness check, it restores the previous release. If migrations are pending, it stops before switching so you can review the database changes first.

