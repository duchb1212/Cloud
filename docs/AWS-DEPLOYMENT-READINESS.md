# AWS Deployment Readiness — LinguaLive

**15/11/2026 — BLOCKED, audit READ-ONLY. Không có module cloud nào được xác nhận READY.**

Lệnh STS bằng profile `lingualive-readonly` thất bại, exit255: `The config profile (lingualive-readonly) could not be found`. Đã dừng mọi AWS account operation. Account/ARN, non-root identity, quyền đọc, tài nguyên và billing đều chưa xác minh. Chi tiết ở [inventory](AWS-RESOURCE-INVENTORY.md); hành động tiếp theo ở [deployment plan](AWS-DEPLOYMENT-PLAN.md).

Source audit áp dụng cho working tree của branch `main`, HEAD `5e930a0505fb3b7b9556354df7f27ac994d0060f`, bao gồm nhiều thay đổi chưa commit và file chưa track. Không đồng nhất working tree này với một fresh clone từ commit đó. Không đọc production env, không chạy cloud smoke tests, build/deploy, init/migration hoặc sửa source trong audit.

## 1. Quy tắc trạng thái

| Trạng thái | Điều kiện sử dụng |
| --- | --- |
| READY | Code, cấu hình, tài nguyên và luồng thực đã được kiểm chứng trong môi trường đích. Local/mock pass chưa đủ. |
| EXISTS_NOT_READY | Đã xác minh tài nguyên AWS tồn tại nhưng còn điều kiện chưa đạt. Chưa dùng trạng thái này vì chưa truy cập được AWS. |
| MISSING | Kiểm tra đủ quyền, đúng Account/Region/phạm vi và hết pagination xác nhận không có. Chưa có kết luận MISSING trong audit này. |
| UNKNOWN | Thiếu identity, quyền hoặc bằng chứng AWS. |
| NOT_IMPLEMENTED | Chưa có implementation tương ứng trong workspace; không có nghĩa AWS resource cũng không tồn tại. |

BLOCKED là trạng thái tổng thể của audit, không thay thế trạng thái UNKNOWN của từng tài nguyên.

## 2. Deployment Readiness Matrix

| Module | Code status / bằng chứng | AWS resource status | Configuration status | Missing dependencies / điều kiện | Readiness | Next action |
| --- | --- | --- | --- | --- | --- | --- |
| Frontend deployment | React/Vite có thật; [package](../package.json), [Vite](../vite.config.ts#L34), [CloudFront IaC](../infra/aws/frontend.yaml#L58) | UNKNOWN: bucket/distribution/OAC | Có same-origin `/api/*`; env example chưa đủ cloud | Build env thực; HTTPS origin; API/auth hoạt động; release bundle | UNKNOWN | Audit bucket/distribution rồi build artifact với cấu hình đã duyệt |
| Backend deployment | Python3.12/aiohttp, khoảng30 business handlers; [integration](../application-backend/src/lingualive_api/integration.py#L24), [Dockerfile](../application-backend/Dockerfile) | UNKNOWN: ECR/ECS/ALB/task role | Có cloud mode và task template; auth/readiness còn vấn đề | Linux image/architecture, data bootstrap, Cognito, secret delivery | UNKNOWN | Sửa các blocker ở mục3 trong task riêng, sau đó kiểm container/dev cloud |
| OCR Nhật | HTTP `/ocr`, worker thật; [provider](../meikipop-ocr-server/src/meikipop_ocr_server/ocr/providers/meikiocr/provider.py), [Dockerfile.cloud](../meikipop-ocr-server/Dockerfile.cloud) | UNKNOWN: OCR service/image/Cloud Map | IaC có1 OCR service, port8080 | Chọn đúng Dockerfile; model; Linux wheels; DNS/SG; tải/latency | UNKNOWN | Kiểm ECR/ECS hiện hữu, xác nhận image digest và health/inference |
| OCR Trung cloud wiring | Có [RapidOCR provider](../meikipop-ocr-server/src/meikipop_ocr_server/ocr/providers/rapidocr/provider.py); chưa có service/image recipe Trung trong IaC | UNKNOWN | [services](../infra/aws/services.yaml#L86) chỉ đặt OCR_SERVICE_URL, thiếu OCR_CHINESE_SERVICE_URL | Recipe/environment/network cho ZH sau inventory | NOT_IMPLEMENTED cho cloud wiring | Bổ sung deployment Trung trong task được duyệt; không tự bỏ yêu cầu Nhật/Trung |
| Authentication | Cognito SDK/JWT verifier có code; account lifecycle chưa hoàn chỉnh | UNKNOWN: pool/client/issuer | Cognito hiện phụ thuộc LOCAL_AUTH_ENABLED; UI nhiều action vẫn local | Cognito-only wiring; confirm/reset/email/password/refresh/profile attributes | UNKNOWN | Dùng lại đúng pool/public client sau khi xác minh; hoàn thiện auth end-to-end |
| Database | [AwsDynamoStore](../application-backend/src/lingualive_api/persistence/dynamo_aws.py#L17), scoped repository, schema v1 | UNKNOWN: table/GSI/model marker/PITR | Có DYNAMODB_TABLE/AWS_REGION; không chấp nhận local endpoint ở cloud | Table đúng pk/sk/gsi1, model marker, IAM, kế hoạch dữ liệu cũ | UNKNOWN | Describe schema/backup trước, init riêng sau phê duyệt |
| Object Storage | [S3ObjectStore](../application-backend/src/lingualive_api/persistence/s3.py#L15), presigned PUT/adoption | UNKNOWN: bucket/Region/CORS/policies | Có S3_BUCKET; FE cần VITE_S3_BUCKET | Upload integrity/bounded read, exact CORS, retention, task role | UNKNOWN | Audit bucket hiện hữu; kiểm luồng cloud PUT→job→result sau phê duyệt |
| Dictionary/popup | Lexicon/readings/examples/translation có code; Docker chuẩn bị assets lúc build | UNKNOWN: container/compute | APP_DATA_DIR=/tmp/appdata trong recipe | Linux build, model/license/checksum, RAM/latency | UNKNOWN | Kiểm artifact; không copy venv/macOS data directory nguyên trạng |
| API Gateway/WebSocket | AsyncAPI/HTTP route declarations tồn tại; chưa có ticket/subscribe/broadcast handlers | UNKNOWN | Reserved `.invalid` endpoint; FE hiện HTTP polling | App WS authorization, lifecycle/reconnect/connection registry nếu giữ scope | NOT_IMPLEMENTED | Chốt ALB HTTP và yêu cầu GatewayWS; không dựng thêm public HTTP API trùng |
| Realtime/Chime | Room/membership/OCR polling thật; mic/camera/chat liên thiết bị chưa triển khai | UNKNOWN | Không có Chime SDK dependency/meeting credentials implementation | Backend meeting/attendee + frontend media/data messages | NOT_IMPLEMENTED | Xác nhận scope, reuse tài nguyên sau inventory; room DB không thay media transport |
| Recording/playback | Chỉ browser MediaRecorder/blob; history cloud playback unavailable | UNKNOWN | Chưa có start/stop recording/playback handler | Media pipeline/storage/permission/playback implementation nếu giữ scope | NOT_IMPLEMENTED | Tách khỏi ghi màn hình local; không nghiệm thu như cloud recording |
| Domain/HTTPS | IaC dùng CloudFront HTTPS/default domain; origin ALB đang HTTP | UNKNOWN: DNS/ACM/distribution | Chưa khai custom domain/ACM/Route53 trong template | Chốt domain, origin TLS, exact origins, viewer certificate Region | UNKNOWN | Audit DNS/cert có sẵn; custom domain không bắt buộc nếu chấp nhận CloudFront domain |
| Monitoring | Structured logs; retention14ngày; có thêm monitoring IaC trong lúc audit; readiness luôn503 | UNKNOWN: logs/alarms/SNS/dashboard/health | ALB chỉ probe `/health/live`; monitoring template cần actual dimensions/email | Readiness thật, metric scoping, subscription/delivery và operational thresholds | UNKNOWN | Sửa semantic health; kiểm logs/alarms hiện hữu, không coi liveness hoặc template là nghiệm thu |
| Backup/rollback | Có local export; IaC chưa khai PITR/versioning/Retain/restore workflow | UNKNOWN: backup thực | Chưa có cloud restore/release rollback được kiểm chứng | Retention, backup trước thay đổi, previous image/frontend artifact, restore rehearsal | NOT_IMPLEMENTED cho quy trình cloud hoàn chỉnh | Inventory backup trước khi đề xuất thêm; không reset/migrate dữ liệu |

## 3. Những việc bắt buộc trước khi public deploy

1. **Gỡ cổng identity, không thay profile.** Người sở hữu cấu hình đúng profile read-only, non-root và đúng account. Audit lại tài nguyên/Region/CloudTrail trước quyết định tạo hay tái sử dụng. Tên trong IaC không chứng minh có tài nguyên.
2. **Chốt source release có thể tái tạo.** Git status hiện có cả source quan trọng chưa track, như integration/lexicon và hook phòng mới. Image build từ working tree có thể khác fresh clone/GitHub. Chọn commit/artifact và contract version được owner duyệt; không tự commit, và không đưa local DB/model cache/secret vào Git.
3. **Chọn đúng OCR image.** [Dockerfile mặc định OCR](../meikipop-ocr-server/Dockerfile#L4) thực tế copy và chạy application backend, expose8081. [Dockerfile.cloud](../meikipop-ocr-server/Dockerfile.cloud#L1) mới là recipe MeikiOCR/Python3.12/8080. [Dockerfile.ecs](../meikipop-ocr-server/Dockerfile.ecs#L1) lại mặc định3.14; chưa có bằng chứng build/runtime cho phiên bản này. Không dùng default build/Compose cũ một cách tự động.
4. **Hoàn thiện Cognito-only.** [app](../application-backend/src/lingualive_api/app.py#L215) chỉ tạo Cognito authenticator qua [local integration](../application-backend/src/lingualive_api/local_integration.py#L100). Tắt LOCAL_AUTH_ENABLED hiện làm verifier chưa cấu hình; bật như Dockerfile lại bật cả local auth. Cần tách wiring thay vì bỏ flag ngay. [Signup](../src/hooks/useLearningApi.ts#L65) chưa gọi [confirm](../src/api/auth.ts#L20); nhiều account actions vẫn `/local-auth/*`, nhưng CloudFront chỉ forward `/api/*`. Chỉ thêm route proxy cũng không biến local account thành Cognito account.
5. **Xác định authority cho profile và dữ liệu local.** [ProfileProvisioner](../application-backend/src/lingualive_api/cognito.py#L91) có thể tạo email `@cognito.invalid`, luôn đặt email_verified=false và chưa dùng tên đã nhập. Identity `local:UUID` khác `cognito:sub`; không tự nối tài khoản/dữ liệu theo cùng email hoặc copy file SQLite local lên cloud rồi coi là đã migrate.
6. **Chuẩn bị table đúng schema và model v1.** [base](../infra/aws/base.yaml#L25) khớp pk/sk/gsi1, nhưng chưa tạo marker SYSTEM#MODEL/META. [ensure_table](../application-backend/src/lingualive_api/persistence/dynamo.py#L75) có thể create table/ghi marker; app không tự init và [storage health](../application-backend/src/lingualive_api/persistence/dynamo.py#L101) cần marker. Đây là write cần phê duyệt riêng, không chạy trong audit.
7. **Sửa health check cho cloud.** [readiness](../application-backend/src/lingualive_api/app.py#L101) luôn503 và báo Cognito chưa cấu hình; [ALB](../infra/aws/platform.yaml#L106) chỉ kiểm liveness. Phải kiểm đúng các dependency thiết yếu, không sửa thành luôn200 để có target xanh.
8. **Review S3 integrity.** [S3 put](../application-backend/src/lingualive_api/persistence/s3.py#L75) ghi đè unconditional; presigned PUT còn hạn có thể thay bytes trên key đã adopt. [read_unverified](../application-backend/src/lingualive_api/persistence/s3.py#L66) HEAD rồi GET.read không giới hạn stream nếu object đổi giữa hai bước. Cần bounded read và kế hoạch finalize/version/checksum/immutable phù hợp. Checksum hiện có có thể phát hiện mismatch; chưa có bằng chứng cross-user bypass.
9. **Review secret và origin TLS.** [platform](../infra/aws/platform.yaml#L140) khai signing material dưới dạng SSM String, dẫn xuất từ OriginSecret; cùng origin value được dùng trong ALB rule/CloudFront header. Đây là nội dung template, chưa phải kết luận cấu hình AWS thực. Không đọc giá trị khi audit. [frontend](../infra/aws/frontend.yaml#L79) đang HTTP-only tới ALB; cần chốt transport bảo vệ origin secret trước public deployment. NoEcho không bảo vệ mọi nơi giá trị được truyền xuống.
10. **Cloud env đúng và đồng nhất.** Backend cần APP_ENV=cloud, DEPLOYMENT_MODE=cloud, PERSISTENCE_ENABLED=1, AWS_REGION, DYNAMODB_TABLE, S3_BUCKET, Cognito pool/client/Region và internal OCR URL; không DYNAMODB_ENDPOINT. FE build cần VITE_API_MODE=real, VITE_AUTH_MODE=cognito, VITE_COGNITO_USER_POOL_ID, VITE_COGNITO_CLIENT_ID, VITE_API_BASE_URL và VITE_S3_BUCKET. VITE_* là public config, không chứa secret. Backend và bucket CORS phải khớp chính xác HTTPS frontend origin.
11. **Kiểm container Linux và tài nguyên.** Backend Python support3.12; PyJWT[crypto] chưa pin/lock đầy đủ ở [pyproject](../application-backend/pyproject.toml#L9)/[Dockerfile](../application-backend/Dockerfile#L14). Locks ghi tested macOSarm64, không chứng minh Linux/ECS. IaC API0.5vCPU/1GiB và OCR2vCPU/4GiB chưa là benchmark; phải đo startup/RAM/inference/dịch popup. Backend Docker có download lexicon/examples/translation lúc build: không kết luận thiếu assets chỉ vì local data bị ignore.

## 4. Network và kiến trúc tích hợp dự kiến — DRAFT

Sơ đồ mô tả code/IaC hiện có và phần chưa triển khai, **không mô tả tài nguyên AWS đang chạy**:

```mermaid
flowchart LR
  FE["React/Vite — code có"] --> CF["CloudFront + private S3 frontend — IaC, AWS UNKNOWN"]
  FE --> AUTH["Cognito — code một phần, AWS UNKNOWN"]
  CF -->|"/api/*"| ALB["ALB — IaC, AWS UNKNOWN"]
  ALB --> API["aiohttp app + worker + lexicon — code có"]
  API --> DB["DynamoDB — adapter/IaC, AWS UNKNOWN"]
  FE -->|"signed frame PUT"| S3["S3 objects — adapter/IaC, AWS UNKNOWN"]
  API --> S3
  API --> DNS["Cloud Map private DNS — IaC, AWS UNKNOWN"]
  DNS --> JA["OCR Nhật — provider/recipe có"]
  DNS -.-> ZH["OCR Trung — provider có, cloud wiring chưa có"]
  FE -.-> WS["App GatewayWS — NOT_IMPLEMENTED"]
  FE -.-> CHIME["Chime media/chat/recording — NOT_IMPLEMENTED"]
```

IaC nhận VpcId/SubnetIds từ ngoài; không tự tạo VPC/subnets/IGW/NAT. ALB internet-facing và Fargate public IP yêu cầu subnets/AZ/routes/DNS/egress phù hợp. Không mặc định thêm NAT khi layout hiện tại không cần; nếu đổi private-subnet layout thì phải review egress/endpoints và chi phí riêng. SG dự kiến chỉ ALB→API8081, API→OCR8080; mặc định ALB ingress có thể mở0.0.0.0/0 nếu chưa đặt prefix list. Namespace cố định `lingualive.local` cần kiểm collision và tương thích với allowlist hostname trong [config](../application-backend/src/lingualive_api/config.py#L98).

Public REST qua ALB là phương án đã có template; tài liệu DRAFT cũ đề cập API Gateway/EC2. Chưa tự xác nhận thay quyết định D03/D11. Không dựng thêm API Gateway/Lambda chỉ để trùng luồng HTTP hiện tại. Raw OCR aiohttp `/ws` nhận binary không phải app GatewayWS; public frame path hiện có là HTTP/S3 + jobs/polling.

CloudFront/IAM/Route53 là global; bucket và stack vẫn có Region riêng. Custom viewer certificate CloudFront dùng ACM tại us-east-1, còn ALB certificate theo Region của ALB. [AWS certificate requirements](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cnames-and-https-requirements.html). Default CloudFront domain và custom-domain deployment là hai lựa chọn phải ghi rõ, không tự mua domain hay tạo cert.

## 5. Chi phí và rủi ro chưa xác minh

**Đọc bổ sung do workspace đổi trong lúc audit:** [monitoring.yaml](../infra/aws/monitoring.yaml) mới xuất hiện ngoài thao tác audit. File khai SNS topic/email subscription, 3 log metric filters, 8 alarms và dashboard; không có AWS Budget/cost cap. Chưa xác minh bất kỳ tài nguyên nào đã deploy. Custom metrics dùng namespace LinguaLive và chưa có dimension environment, cần tránh gộp nhiều environment. Cần actual ALB/target group dimensions và email subscription confirmation; p95 TargetResponseTime không phải latency OCR end-to-end. Metric filters/alarms/dashboard/SNS/Logs Insights có thể có phí, không được coi miễn phí hay là cơ chế giới hạn chi tiêu.

Mô tả [OCR memory alarm](../infra/aws/monitoring.yaml#L132) ghi task2GB, nhưng [services](../infra/aws/services.yaml#L33) khai4096MiB. Cần thống nhất mô tả/threshold với task definition thực sau inventory; đây là mâu thuẫn source, không phải cấu hình live đã xác minh.

Không đọc được billing/resource usage, chưa xác minh credits/free-tier/tax/giá theo Region. Không đưa số tiền chính xác và không gọi DynamoDB/Cognito/CloudFront/SSM là miễn phí cho tài khoản này.

| Nguồn chi phí | Bằng chứng cấu hình local | Điều cần xác minh |
| --- | --- | --- |
| Fargate | API min1/max2 task0.5vCPU/1GiB; OCR1 task2vCPU/4GiB | Số task đang RUNNING, CPU architecture, thời gian, disk, demand; có phí khi để service chạy dù ít người dùng |
| ALB/public IPv4/NAT | IaC ALB và task public IP; không khai NAT | LB usage/LCU, IP associations; NAT/EC2/EIP cũ có tồn tại không |
| ECR/S3/DynamoDB | Images; object frames/OCR; PAY_PER_REQUEST table | Storage/request/transfer, GSI, retention, backup; lifecycle frames1ngày chỉ là template |
| CloudWatch/CloudFront | Logs retention14ngày, edge delivery | Ingestion/retention/requests/egress; không coi HTTPS default domain là toàn bộ hosting miễn phí |
| Chime/pipelines/queues/other services | Chưa có implementation/IaC tương ứng | Nếu thêm cần scope và dự toán riêng; không tự tạo để thử |

Các đơn vị tính tham khảo từ [AWS Fargate pricing](https://aws.amazon.com/fargate/pricing/), [VPC pricing](https://aws.amazon.com/vpc/pricing/) và [ELB pricing](https://aws.amazon.com/elasticloadbalancing/pricing/). Đây là dữ liệu giá công khai, không phải bill tài khoản. Tài nguyên không có trong source vẫn có thể tồn tại và phát sinh phí; chưa đủ bằng chứng xác định tài nguyên bỏ hoang.

## 6. Mâu thuẫn tài liệu cần giữ rõ

- [GROUP-01](GROUP-01-BACKEND-FOUNDATION.md), [GROUP-02](GROUP-02-DATABASE-AND-STORAGE.md) và [application env proposal](env/application.env.example) ghi các mốc local trước đây. Cloud adapters/IaC nay đã có nhưng chưa chứng minh AWS deploy.
- [LOCAL-SETUP](LOCAL-SETUP.md#L114)/[backend README](../application-backend/README.md#L3) còn nhắc42handlers/Admin; current integration còn30 và Admin đã bỏ theo yêu cầu. Audit không tự thêm lại Admin.
- [OpenAPI](../contracts/openapi.yaml#L5) metadata nói mọi app endpoint chưa triển khai: đó là snapshot cũ, nay đã có handlers thực. [AsyncAPI](../contracts/asyncapi.yaml#L9) vẫn chỉ host reserved, không phải endpoint đã deploy.
- [contract-version](../contracts/contract-version.json) vẫn0.1.0-draft.1/DRAFT, approved_by rỗng; [approval policy](../contracts/approval-policy.json) chuyển cơ chế xác nhận sang owner Nguyễn Tài Đức, không tự phê duyệt contract. Audit giữ nguyên bundle và trạng thái DRAFT.
- [.env.example](../.env.example) thiếu một số biến cloud đang được code dùng; [.figma/make/deploy](../.figma/make/deploy) là Figma hosting, không phải script deploy AWS. README tại root không tìm thấy.

Không sửa các tài liệu lịch sử, contract, env hoặc production source trong audit. Không có cloud integration test hay AWS acceptance pass trong báo cáo này.
