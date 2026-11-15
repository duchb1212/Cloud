param(
  [Parameter(Mandatory)][string]$ApiTag,
  [Parameter(Mandatory)][string]$OcrTag,
  [int]$ApiCount = 1,
  [int]$OcrCount = 1
)
. "$PSScriptRoot\aws-env.ps1"
aws cloudformation deploy --template-file infra/aws/services.yaml `
  --stack-name "lingualive-$ENVN-services" `
  --parameter-overrides Env=$ENVN SubnetIds=$SUBS `
    "ApiImage=$REGISTRY/lingualive-$ENVN-api:$ApiTag" "OcrImage=$REGISTRY/lingualive-$ENVN-ocr:$OcrTag" `
    TableName=$TABLE BucketName=$BUCKET UserPoolId=$POOL UserPoolClientId=$CLIENT `
    "FrontendOrigin=https://$DOMAIN" ApiDesiredCount=$ApiCount OcrDesiredCount=$OcrCount `
  --region $REGION
