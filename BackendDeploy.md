## Edit the production .env
ssh root@200.234.45.233
## nano /var/www/aibus-api/.env
systemctl restart aibus-api
## curl -fsS https://api.aibus.store/health/ready


## Deploy newly published code
Push your changes to main in the GitHub repository, then run this on the VPS:
## ---> /var/www/aibus-api/deploy-main