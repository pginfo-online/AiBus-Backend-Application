#### scneraio 1 


## Edit the production .env
ssh root@200.234.45.233
## nano /var/www/aibus-api/.env
systemctl restart aibus-api
## curl -fsS https://api.aibus.store/health/ready


### scneraio 2 



Step 1: Verify Build & Commit Changes to main


cd /Users/worknai/Documents/2030/jan/AiBusNew/baceknd
npm run build
npm test


Step 2: push the updated code

Step 3: Audit Production Environment Variables

nano /var/www/aibus-api/.env

Step 4: Deploy on the VPS

/var/www/aibus-api/deploy-main

Step 5: Post-Deploy Verification & Smoke Checks

curl -fsS https://api.aibus.store/health/ready

  

  