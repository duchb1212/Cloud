# AWS Resource Inventory — LinguaLive

**15/11/2026 — BLOCKED tại cổng identity. Audit READ-ONLY, chưa deploy.**

Source snapshot: branch main, HEAD và ref origin/main cùng là 5e930a0505fb3b7b9556354df7f27ac994d0060f, cộng working tree có nhiều thay đổi/file chưa track. Mốc ghi nhận local source 2026-11-15T15:24:57Z (22:24:57 tại Việt Nam); không phải thời gian CloudTrail event. Không fetch/commit/push. Liên quan: [Readiness](AWS-DEPLOYMENT-READINESS.md), [Deployment Plan](AWS-DEPLOYMENT-PLAN.md).

## 1. Kết quả truy cập thực tế

Lệnh AWS duy nhất được thử:

~~~bash
aws sts get-caller-identity --profile lingualive-readonly
~~~

| Lần chạy | Kết quả thực tế | Kết luận |
| --- | --- | --- |
| Sandbox | Exit127: operation not permitted: aws | Hạn chế thực thi, chưa phải kết quả xác thực AWS |
| Sau khi được phép thực thi ngoài sandbox | Exit255: The config profile (lingualive-readonly) could not be found | Profile không tồn tại trong ngữ cảnh CLI đang chạy; chưa xác minh identity |

Account ID, ARN, root/non-root, phiên đăng nhập và quyền đọc đều UNKNOWN. ap-southeast-1 là Region người dùng cung cấp, chưa được xác nhận từ tài khoản.

Đã dừng toàn bộ AWS account operations sau lỗi. Không dùng profile lingualive/default, không đọc credentials/config/token cache hệ thống, không mở AWS console thay cho identity gate, không thử tìm khóa. Không thực hiện List/Describe/Get tài nguyên, CloudTrail hay billing. Không có kết luận tài khoản trống hoặc tài nguyên đã bị xóa.

## 2. Quy tắc bằng chứng

- UNKNOWN không đồng nghĩa MISSING. Chỉ ghi MISSING khi truy vấn đúng tài khoản/Region/phạm vi, đủ quyền và xử lý hết pagination xác nhận không có.
- Tất cả tên trong cột Resource bên dưới là ứng viên từ IaC hoặc loại tài nguyên cần kiểm; chưa có Name/ID/ARN cloud được xác minh. ENV/account là placeholder, không phải cấu hình tài khoản thực.
- Cột truy vấn là danh sách PENDING cho lần audit tiếp theo, không phải lệnh đã chạy. Mỗi lệnh phải dùng đúng profile lingualive-readonly; regional operations phải chỉ định Region rõ ràng.
- Tên giống LinguaLive, file template tồn tại, stack từng xuất hiện trong Git hoặc event cũ không chứng minh tài nguyên hiện tại thuộc dự án hay đang hoạt động.
- Không có tài nguyên nào được xác nhận READY, EXISTS_NOT_READY, MISSING, đã xóa hoặc chắc chắn tái sử dụng trong audit này.

## 3. Resource Inventory

| Service | Resource Name/ID / đầu mối IaC | Region/phạm vi cần kiểm | Hiện tại | Bằng chứng project / vai trò | Tái sử dụng | Truy vấn chỉ đọc còn pending |
| --- | --- | --- | --- | --- | --- | --- |
| EC2 Instances | UNKNOWN | Singapore, sau đó các Region được bật | UNKNOWN | Chưa gắn với dự án; có thể host cũ | Chưa đánh giá | ec2 describe-instances |
| ECS Clusters | UNKNOWN; IaC lingualive-ENV | Regional | UNKNOWN | [platform:41](../infra/aws/platform.yaml#L41), API/OCR compute | Cần kiểm ownership/health | ecs list-clusters, describe-clusters |
| ECS Services/Tasks | UNKNOWN; IaC api, ocr | Regional | UNKNOWN | [services:28](../infra/aws/services.yaml#L28), Fargate API/OCR Nhật | Cần kiểm deployments/task state | list-services, describe-services, list-tasks, describe-tasks; không dump task env/secrets |
| ECR | UNKNOWN; IaC lingualive-ENV-api và -ocr | Regional | UNKNOWN | [platform:23](../infra/aws/platform.yaml#L23), image registry | Cần digest/architecture | ecr describe-repositories, describe-images |
| Lambda | UNKNOWN | Regional; kiểm riêng edge-related Region nếu có | UNKNOWN | Không khai trong4template; chưa xác minh liên hệ | Chưa đánh giá | lambda list-functions với projection metadata, không environment/code |
| ASG / ECS Application Auto Scaling | UNKNOWN | Regional | UNKNOWN | Không khai EC2ASG; [ECS API scaling](../infra/aws/services.yaml#L116) min1/max2 | Chưa đánh giá | autoscaling describe-auto-scaling-groups; application-autoscaling describe-scalable-targets |
| VPC | UNKNOWN; input VpcId | Regional | UNKNOWN | [platform:6](../infra/aws/platform.yaml#L6); IaC nhận network có sẵn | Ưu tiên kiểm network cũ | ec2 describe-vpcs |
| Subnets | UNKNOWN; input SubnetIds | Regional/AZ | UNKNOWN | ALB/Fargate cần đúng VPC/AZ/routes | Có điều kiện sau kiểm tra | ec2 describe-subnets |
| Route tables / ACL / ENI | UNKNOWN | Regional/VPC | UNKNOWN | Ingress/egress và dependency cũ | Chưa đánh giá | describe-route-tables, describe-network-acls, describe-network-interfaces |
| Security Groups | UNKNOWN; IaC AlbSg/ApiSg/OcrSg | Regional | UNKNOWN | [platform:64](../infra/aws/platform.yaml#L64), ALB→API8081→OCR8080 | Cần rule review | ec2 describe-security-groups |
| Internet Gateway | UNKNOWN | Regional/VPC | UNKNOWN | Public-subnet layout cần egress phù hợp | Chưa đánh giá | ec2 describe-internet-gateways |
| NAT Gateway | UNKNOWN | Regional | UNKNOWN | Không có trong IaC; không tự coi là bắt buộc | Không tạo thêm trước inventory | ec2 describe-nat-gateways |
| Elastic IP / public IPv4 | UNKNOWN | Regional | UNKNOWN | Có thể phát phí; ECS template bật public IP | Chưa đánh giá | ec2 describe-addresses, đối chiếu ENI/task associations |
| ELB / ALB | UNKNOWN; IaC internet-facing Alb | Regional | UNKNOWN | [platform:91](../infra/aws/platform.yaml#L91), public API origin | Cần listener/SG/health | elbv2 describe-load-balancers, describe-listeners |
| Target Groups / Target Health | UNKNOWN; IaC ApiTargetGroup | Regional | UNKNOWN | [platform:99](../infra/aws/platform.yaml#L99), API8081 /health/live | Chưa đánh giá | describe-target-groups, describe-target-health |
| Route53 | UNKNOWN | Global hosted zones; resolver regional | UNKNOWN | Custom DNS nếu có; IaC chưa khai record | Ưu tiên kiểm zone cũ | route53 list-hosted-zones, list-resource-record-sets |
| Cloud Map | UNKNOWN; IaC lingualive.local / ocr | Regional/VPC | UNKNOWN | [platform:58](../infra/aws/platform.yaml#L58), DNS nội bộ API→OCR | Kiểm namespace collision | servicediscovery list-namespaces, list-services, list-instances |
| DynamoDB | UNKNOWN; IaC lingualive-ENV-app | Regional | UNKNOWN | [base:25](../infra/aws/base.yaml#L25), profile/session/room/vocab/job metadata | Cần schema/model marker/backup | list-tables, describe-table, describe-continuous-backups, describe-time-to-live |
| S3 assets | UNKNOWN; IaC lingualive-ENV-sg-assets-account | List global, bucket có Region riêng | UNKNOWN | [base:45](../infra/aws/base.yaml#L45), frame/OCR/recording references | Cần Region/CORS/encryption/retention | s3api list-buckets, get-bucket-location và metadata CORS/versioning/lifecycle/public access |
| S3 frontend | UNKNOWN; IaC lingualive-ENV-web-account | Bucket regional | UNKNOWN | [frontend:18](../infra/aws/frontend.yaml#L18), static bundle/OAC | Cần distribution association | Bucket metadata; không đọc object body |
| RDS | UNKNOWN | Regional | UNKNOWN | Không có adapter RDS trong ứng dụng hiện tại | Không mặc định cần tạo | rds describe-db-instances, describe-db-clusters |
| EFS | UNKNOWN | Regional | UNKNOWN | Không có mount trong ECS template | Không mặc định cần tạo | efs describe-file-systems, describe-mount-targets |
| Cognito User Pools/Clients | UNKNOWN; IaC lingualive-ENV, public SRP client | Regional | UNKNOWN | [base:76](../infra/aws/base.yaml#L76), authentication | Cần issuer/client/flow đúng | list-user-pools, describe-user-pool, list-user-pool-clients; không lấy client secret |
| API Gateway REST | UNKNOWN | Regional | UNKNOWN | Draft cũ đề cập; IaC hiện tại là ALB | Không tạo trùng API | apigateway get-rest-apis, metadata stages/resources |
| API Gateway HTTP/WebSocket | UNKNOWN | Regional | UNKNOWN | App WS handlers chưa triển khai | Kiểm protocol trước reuse | apigatewayv2 get-apis, get-stages, selected routes/integrations |
| Chime SDK Meetings | UNKNOWN | Control endpoint và MediaRegion cần kiểm riêng | UNKNOWN | Group media code chưa triển khai | Chưa đánh giá | Kiểm listing API/CLI hỗ trợ và quyền trước; không tạo meeting để dò; không list được giữ UNKNOWN |
| Chime SDK Media Pipelines | UNKNOWN | Regional theo loại pipeline | UNKNOWN | Cloud recording code chưa triển khai | Chưa đánh giá | chime-sdk-media-pipelines list-media-pipelines nếu được hỗ trợ/cấp quyền; không create/capture |
| CloudFront | UNKNOWN; IaC distribution comment lingualive-ENV | Global | UNKNOWN | [frontend:58](../infra/aws/frontend.yaml#L58), HTTPS frontend và /api/* | Cần origins/behaviors/cert metadata | list-distributions với projection bỏ origin custom-header values |
| ACM | UNKNOWN | Singapore cho ALB nếu dùng; us-east-1 cho CloudFront custom viewer cert | UNKNOWN | HTTPS/custom domain nếu có | Cần issued, đúng domain/Region | acm list-certificates, describe-certificate; không export key |
| CloudFormation | UNKNOWN; chưa biết tên stack thực | Mỗi Region của stack | UNKNOWN | 4template có trong repo, không phải bằng chứng deploy | Ưu tiên stack cũ | list-stacks, list-stack-resources, describe-stack-events; project metadata, không raw parameters/secret outputs |
| IAM Roles/Policies | UNKNOWN | Global | UNKNOWN | [platform:149](../infra/aws/platform.yaml#L149), task/execution roles | Cần scope/trust qua quản trị viên | list-roles, list-attached-role-policies, list-role-policies, get-policy metadata |
| CloudWatch Logs | UNKNOWN; IaC /lingualive/ENV/api và /ocr | Regional | UNKNOWN | [platform:46](../infra/aws/platform.yaml#L46), retention14ngày trong template | Kiểm dung lượng/retention thực | logs describe-log-groups; không đọc log events có thể chứa secret |
| CloudWatch Alarms | UNKNOWN | Regional | UNKNOWN | Chưa khai alarm trong4template | Kiểm alarm cũ trước | cloudwatch describe-alarms |
| CloudTrail | UNKNOWN | Event history theo từng Region | UNKNOWN | Chưa đọc được event nào | Chưa xác minh lịch sử | cloudtrail lookup-events; chỉ event/resource/error metadata đã lọc |
| KMS | UNKNOWN | Regional, kể cả multi-Region key replicas | UNKNOWN | Encryption/grants nếu thực sự có | Không suy ra cần CMK mới | kms list-keys, describe-key, list-aliases; không decrypt |
| SSM parameter metadata | UNKNOWN; IaC /lingualive/ENV/cursor-secret | Regional | UNKNOWN | [platform:140](../infra/aws/platform.yaml#L140), signing material dạng String trong template | Cần security review | ssm describe-parameters; không đọc parameter values |
| Secrets Manager metadata | UNKNOWN | Regional | UNKNOWN | Chưa chứng minh secret cũ nào tồn tại/bị xóa hoặc liên quan KMS grants | Chưa đánh giá | list-secrets/describe-secret metadata nếu được phép; tuyệt đối không GetSecretValue |
| SQS | UNKNOWN | Regional | UNKNOWN | Worker hiện chưa dùng queue service riêng | Không thêm chỉ vì có OCR jobs | list-queues, selected get-queue-attributes; không receive messages |
| SNS | UNKNOWN | Regional | UNKNOWN | Notifications/alarms nếu đã có | Chưa đánh giá | list-topics, selected topic metadata |
| EventBridge | UNKNOWN | Regional | UNKNOWN | Scheduling/event routing nếu đã có | Chưa đánh giá | events list-event-buses, list-rules, target metadata |
| Resource Explorer / Tagging | UNKNOWN | Regional/index coverage | UNKNOWN | Bổ trợ discovery/attribution | Không coi là inventory đầy đủ | resource-explorer-2 list-indexes; resourcegroupstaggingapi get-resources; không tạo index |
| Billing/Cost Explorer/Budgets | UNKNOWN | Account/global, phụ thuộc quyền | UNKNOWN | Không đọc được usage/bill/credits | Không tạo/bật dịch vụ | Chỉ Get/List được phép sau identity gate; không tạo Budget/Lake/Athena query |

## 4. Lịch sử CloudTrail — chưa xác minh

Các hoạt động dưới đây là đầu mối người dùng đã quan sát, không phải event được agent truy vấn:

| Nhóm hoạt động | Thời điểm/Region/resource ID | Đối chiếu còn thiếu | Kết luận |
| --- | --- | --- | --- |
| CreateChangeSet / ExecuteChangeSet | UNKNOWN | Event result/error, stack ID/status/rollback, physical resource IDs hiện tại | USER_REPORTED, không chứng minh deployment thành công |
| Cognito InitiateAuth | UNKNOWN | Pool/client, event result/error và hiện trạng; không đọc auth parameters/token | Không chứng minh đăng nhập thành công hoặc pool còn tồn tại |
| EC2 SG/ENI | UNKNOWN | Event name/result và Describe từng ID | Chưa xác định tạo/cập nhật/xóa |
| ELB/ACM | UNKNOWN | Event resource ARN và trạng thái LB/cert hiện tại | Chưa xác định hoạt động/đã xóa |
| KMS grants | UNKNOWN | Key/grant metadata, actor, resource association cụ thể | Không suy ra do secret/bucket nào tạo hoặc thuộc LinguaLive |
| Service Discovery | UNKNOWN | Namespace/service/VPC/stack ownership | Chưa xác minh liên hệ dự án |

Không suy từ lịch sử Git ra ai đã chạy CloudFormation hoặc pool nào từng được tạo. Một API call trong CloudTrail có thể thất bại; kể cả create thành công cũng phải đối chiếu delete/rollback và Describe hiện tại.

Event history/LookupEvents có phạm vi90ngày management events theo từng Region, không phải toàn bộ data events hay lịch sử vô hạn. Không thấy event trong cửa sổ không chứng minh tài nguyên chưa từng tồn tại. [AWS CloudTrail Event history](https://docs.aws.amazon.com/awscloudtrail/latest/userguide/view-cloudtrail-events.html).

Lần tiếp theo ghi event_time, event_name, event_source, aws_region, event_id, resource ID, kết quả/error đã lọc và trạng thái hiện tại. Không dump raw CloudTrailEvent. Archive/trail/Lake hiện hữu chỉ xem xét nếu được phép; không tự tạo log store hoặc chạy truy vấn trả phí.

## 5. Region, pagination và an toàn cho lần audit tiếp theo

1. Chỉ tiếp tục khi STS đúng profile thành công, non-root và owner xác nhận đúng account. Không tự chuyển profile.
2. Singapore trước, sau đó ec2 describe-regions và các Region được bật; không enable Region mới. CloudFormation/CloudTrail/tagging giúp ưu tiên, không thay inventory đầy đủ. AccessDenied/unsupported/không quét hết giữ UNKNOWN/PARTIAL.
3. IAM/Route53/CloudFront là global; không coi chúng nằm ở Singapore hay us-east-1 như tài nguyên regional. S3 listing global nhưng đọc location từng bucket; CloudFormation stack vẫn có Region riêng.
4. ACM custom viewer cert cho CloudFront ở us-east-1; certificate ALB theo Region ALB. Chime control/media Region kiểm riêng. [AWS certificate requirements](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cnames-and-https-requirements.html).
5. Với command phù hợp, đặt cli-connect-timeout5s, cli-read-timeout30s, no-cli-pager/outputjson. Giữ auto-pagination hoặc theo hết token; chỉ page-size nếu API hỗ trợ. Không dùng no-paginate rồi kết luận đầy đủ. Giới hạn trang/thời gian phải ghi phạm vi còn thiếu. [AWS CLI pagination](https://docs.aws.amazon.com/cli/latest/userguide/cli-usage-pagination.html).
6. Không đọc SSM values/SecureString/SecretString/client secret/access keys/token/private keys/object body. CloudFront origin custom headers, ALB header conditions, stack parameters/outputs và logs có thể chứa secret: chỉ xuất field allowlist. Không mở rộng IAM permissions cho agent.

## 6. Tái sử dụng và chi phí

Trong source có bằng chứng IaC viết cho LinguaLive, chưa có bằng chứng tài nguyên AWS tương ứng tồn tại. Tái sử dụng cần đối chiếu physical ID/stack/tags/account/Region, image digest, origins và network/data ownership. Stack CREATE_COMPLETE/UPDATE_COMPLETE một mình không chứng minh app sẵn sàng. Tài nguyên đã được stack khác quản lý cần kế hoạch tham chiếu/import được review, không tạo lại theo cùng tên.

Template hiện tại có Fargate API min1/max2 (0.5vCPU/1GiB), OCR1task (2vCPU/4GiB), ALB/publicIPv4, ECR, S3/DDB, logs14ngày và CloudFront. Đây là nguồn chi phí dự kiến nếu triển khai, không phải tài nguyên đang chạy đã xác minh. Không kết luận PAY_PER_REQUEST là miễn phí, không áp mức free-tier/CognitoMAU/SSM/SecretsManager cố định cho tài khoản chưa biết.

Chưa đọc billing/usage/credits; không có số tiền thực tế hoặc tài nguyên bỏ hoang được xác nhận. [Fargate pricing](https://aws.amazon.com/fargate/pricing/), [VPC pricing](https://aws.amazon.com/vpc/pricing/), [ELB pricing](https://aws.amazon.com/elasticloadbalancing/pricing/) chỉ là nguồn công khai về đơn vị tính; dự toán phải dựa trên Region/cấu hình/usage và quyền lợi tài khoản được kiểm chứng.

## 7. Nhật ký phạm vi đã làm

- STS đúng profile thất bại như mục1; không có AWS resource query sau đó.
- Đọc source/IaC/docs/env examples qua rg/cat/sed/nl; đọc Git refs và git status --short --untracked-files=normal. Không đọc env thực/credential files.
- Tham khảo tài liệu public AWS cho Region/CloudTrail/pagination/chi phí; không truy vấn tài khoản bằng nguồn khác để vượt identity gate.
- Không chạy Docker build, app startup, cloud smoke tests, migration/init/deploy hoặc billing query. [aws-dynamo-smoke.py](../tools/integration/aws-dynamo-smoke.py) gọi ensure_table có thể create/write; [aws-s3-smoke.py](../tools/integration/aws-s3-smoke.py) PUT/DELETE object: không phải script audit chỉ đọc.
- Chỉ hoàn thiện3báo cáo được yêu cầu; không sửa frontend/backend/OCR/IaC/env thực/contract, không commit/push. Nội dung inventory đã được review để bỏ suy đoán CloudTrail, khẳng định reuse/free-tier chưa chứng minh và dùng liên kết repo tương đối.
