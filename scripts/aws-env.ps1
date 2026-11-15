# Usage: . .\scripts\aws-env.ps1   (dot-source so variables stay in your session)
$ErrorActionPreference = "Stop"
$env:AWS_PROFILE = "lingualive-dev"
$REGION  = "ap-southeast-1"
$ENVN    = "dev"
$ACCOUNT = aws sts get-caller-identity --query Account --output text
$REGISTRY = "$ACCOUNT.dkr.ecr.$REGION.amazonaws.com"
$TABLE   = "lingualive-$ENVN-app"
$BUCKET  = "lingualive-$ENVN-sg-assets-$ACCOUNT"

function Out-Stack($stack, $key) {
  aws cloudformation describe-stacks --stack-name $stack --region $REGION `
    --query "Stacks[0].Outputs[?OutputKey=='$key'].OutputValue" --output text
}
$POOL       = Out-Stack "lingualive-$ENVN-base" "UserPoolId"
$CLIENT     = Out-Stack "lingualive-$ENVN-base" "UserPoolClientId"
$ALB        = Out-Stack "lingualive-$ENVN-platform" "AlbDns"
$DOMAIN     = Out-Stack "lingualive-$ENVN-frontend" "SiteDomain"
$DIST_ID    = Out-Stack "lingualive-$ENVN-frontend" "DistributionId"
$WEB_BUCKET = Out-Stack "lingualive-$ENVN-frontend" "SiteBucketName"
$VPC  = aws ec2 describe-vpcs --filters Name=isDefault,Values=true --query "Vpcs[0].VpcId" --output text --region $REGION
$SUBS = ((aws ec2 describe-subnets --filters Name=vpc-id,Values=$VPC Name=default-for-az,Values=true --query "Subnets[].SubnetId" --output text --region $REGION) -split "\s+") -join ","

$secretFile = Join-Path $env:USERPROFILE ".lingualive-origin-secret"
if (Test-Path $secretFile) { $SECRET = (Get-Content $secretFile).Trim() }

function Get-Token($user, $pass) {
  aws cognito-idp admin-initiate-auth --user-pool-id $POOL --client-id $CLIENT `
    --auth-flow ADMIN_USER_PASSWORD_AUTH --auth-parameters "USERNAME=$user,PASSWORD=$pass" `
    --region $REGION --query "AuthenticationResult.AccessToken" --output text
}
"ACCOUNT=$ACCOUNT POOL=$POOL ALB=$ALB DOMAIN=$DOMAIN"
