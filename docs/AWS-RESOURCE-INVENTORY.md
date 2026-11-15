# Báo cáo 1 — Kiểm kê Tài nguyên AWS (AWS Resource Inventory)

**Thời điểm kiểm tra:** `2026-11-15T22:22:17+07:00`  
**Region mục tiêu:** `ap-southeast-1` (Singapore) & Global (`us-east-1` cho CloudFront/IAM)  
**Profile được phép sử dụng:** `lingualive-readonly`  
**Chế độ kiểm tra:** `READ-ONLY` (Không thực hiện bất kỳ thao tác ghi/sửa/deploy nào)

---

## 1. Kết quả Bước 0 — Kiểm tra quyền truy cập và an toàn (`BLOCKED`)

Lệnh kiểm tra danh tính bắt buộc đã được chạy:

```bash
aws sts get-caller-identity --profile lingualive-readonly
```

**Kết quả thực tế từ AWS CLI trên máy MacBook hiện tại:**

```text
aws: [ERROR]: The config profile (lingualive-readonly) could not be found
Exit code: 255
```

### Tuân thủ quy tắc an toàn Bước 0:
1. **Dừng toàn bộ thao tác truy vấn trực tiếp lên AWS** ngay khi phát hiện profile `lingualive-readonly` chưa tồn tại trên máy.
2. **Không** tự ý chuyển sang profile `lingualive` hay `default`.
3. **Không** tự tìm hoặc đọc file credentials trong hệ thống (`~/.aws/credentials`, `~/.aws/config`).
4. Mọi trạng thái thực tế của tài nguyên trên tài khoản AWS tại thời điểm này được đánh dấu trung thực là **`UNKNOWN (BLOCKED_BY_MISSING_PROFILE)`** cho tới khi bạn cấu hình profile `lingualive-readonly`.

---

## 2. Bảng Kiểm kê Tài nguyên AWS (Resource Inventory)

Bảng dưới đây đối chiếu toàn bộ danh mục tài nguyên AWS dự kiến theo IaC trong repo ([infra/aws/base.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/base.yaml), [infra/aws/platform.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/platform.yaml), [infra/aws/services.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/services.yaml), [infra/aws/frontend.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/frontend.yaml)) và các dịch vụ từng xuất hiện trong lịch sử hoạt động của nhóm:

| Service | Resource Name / ID (Theo IaC / Kiến trúc) | Region | Trạng thái hiện tại | Project liên quan (Bằng chứng) | Vai trò trong kiến trúc | Có thể tái sử dụng không | Bằng chứng / Lệnh kiểm tra (`--profile lingualive-readonly`) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **STS / IAM Identity** | Profile `lingualive-readonly` | Global | `BLOCKED` (Chưa có profile trên máy local) | LinguaLive Audit | Danh tính đọc-duy-nhất để kiểm kê hạ tầng AWS | Cần cấu hình trên máy MacBook | `aws sts get-caller-identity --profile lingualive-readonly` |
| **CloudFormation** | Stack `lingualive-dev-base` (hoặc tên tương đương) | `ap-southeast-1` | `UNKNOWN` (Cần chạy lệnh kiểm tra sau khi có profile) | [infra/aws/base.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/base.yaml) | Quản lý DynamoDB, S3 Assets Bucket, Cognito User Pool & Client | **Có** (Nếu stack ở trạng thái `CREATE_COMPLETE` / `UPDATE_COMPLETE`) | `aws cloudformation list-stacks --region ap-southeast-1 --profile lingualive-readonly` |
| **CloudFormation** | Stack `lingualive-dev-platform` | `ap-southeast-1` | `UNKNOWN` | [infra/aws/platform.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/platform.yaml) | Quản lý ECR, ECS Cluster, ALB, Target Group, Security Groups, Cloud Map, SSM Parameter, IAM Roles | **Có** (Lưu ý ALB tính phí theo giờ nếu đang chạy) | `aws cloudformation describe-stacks --region ap-southeast-1 --profile lingualive-readonly` |
| **CloudFormation** | Stack `lingualive-dev-services` | `ap-southeast-1` | `UNKNOWN` | [infra/aws/services.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/services.yaml) | Quản lý ECS Fargate Services (`api`, `ocr`), Task Definitions, Application Auto Scaling | **Có** (Nếu đã tạo; cần cập nhật image mới) | `aws cloudformation describe-stacks --region ap-southeast-1 --profile lingualive-readonly` |
| **CloudFormation** | Stack `lingualive-dev-frontend` | `ap-southeast-1` / Global | `UNKNOWN` | [infra/aws/frontend.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/frontend.yaml) | Quản lý S3 Web Bucket, CloudFront OAC, CloudFront Function (`SpaRewrite`), CloudFront Distribution | **Có** | `aws cloudformation describe-stacks --region ap-southeast-1 --profile lingualive-readonly` |
| **DynamoDB** | `lingualive-dev-app` (PK `pk`, SK `sk`, GSI `gsi1`) | `ap-southeast-1` | `UNKNOWN` | [infra/aws/base.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/base.yaml#L25-L43), [dynamo_aws.py](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/application-backend/src/lingualive_api/persistence/dynamo_aws.py) | Lưu toàn bộ profile, session, source, upload, job, result manifest, room, membership, vocabulary, idempotency | **Có** (Tái sử dụng 100%, `PAY_PER_REQUEST` thuộc Free Tier) | `aws dynamodb list-tables --region ap-southeast-1 --profile lingualive-readonly` |
| **S3 (Assets)** | `lingualive-dev-sg-assets-<AccountId>` | `ap-southeast-1` | `UNKNOWN` | [infra/aws/base.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/base.yaml#L45-L75), [s3.py](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/application-backend/src/lingualive_api/persistence/s3.py) | Lưu frame upload (`frames/tmp/*`, tự xóa sau 1 ngày), kết quả OCR JSON (`ocr/*`), bản ghi (`recordings/*`) | **Có** (Cần cập nhật `AllowedOrigins` CORS khớp domain CloudFront) | `aws s3api list-buckets --profile lingualive-readonly` |
| **S3 (Frontend)** | `lingualive-dev-web-<AccountId>` | `ap-southeast-1` | `UNKNOWN` | [infra/aws/frontend.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/frontend.yaml#L18-L31) | Lưu gói build tĩnh (`dist/`) của React/Vite phục vụ qua CloudFront OAC | **Có** | `aws s3api list-buckets --profile lingualive-readonly` |
| **Cognito User Pools** | `lingualive-dev` + Public App Client | `ap-southeast-1` | `UNKNOWN` | [infra/aws/base.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/base.yaml#L76-L92), [cognito.py](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/application-backend/src/lingualive_api/cognito.py), [auth.ts](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/src/api/auth.ts) | Đăng ký, xác minh email, đăng nhập SRP (`ALLOW_USER_SRP_AUTH`) và phát hành JWT access token | **Có** (Tái sử dụng ngay nếu đã tạo; Free Tier < 50.000 MAU) | `aws cognito-idp list-user-pools --max-results 20 --region ap-southeast-1 --profile lingualive-readonly` |
| **ECR** | `lingualive-dev-api`, `lingualive-dev-ocr` | `ap-southeast-1` | `UNKNOWN` | [infra/aws/platform.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/platform.yaml#L23-L40) | Lưu trữ Docker image của Application Backend và MeikiOCR Server | **Có** (Giữ tối đa 5 image theo LifecyclePolicy) | `aws ecr describe-repositories --region ap-southeast-1 --profile lingualive-readonly` |
| **ECS Cluster & Services** | Cluster `lingualive-dev`, Services `api` & `ocr` | `ap-southeast-1` | `UNKNOWN` | [infra/aws/platform.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/platform.yaml#L41-L45), [infra/aws/services.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/services.yaml#L49-L115) | Chạy container `api` (0.5 vCPU / 1 GB) và `ocr` (2 vCPU / 4 GB) trên Fargate | **Có** (Lưu ý: Fargate tính phí theo giây khi `DesiredCount > 0`) | `aws ecs list-clusters --region ap-southeast-1 --profile lingualive-readonly` |
| **ALB & Target Group** | `Alb`, `ApiTargetGroup` (port 8081, `/health/live`) | `ap-southeast-1` | `UNKNOWN` | [infra/aws/platform.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/platform.yaml#L91-L139) | Cân bằng tải HTTP phía trước ECS `api`, khóa bằng header `X-Origin-Verify` từ CloudFront | **Có** | `aws elbv2 describe-load-balancers --region ap-southeast-1 --profile lingualive-readonly` |
| **Cloud Map (Service Discovery)** | Namespace `lingualive.local`, Service `ocr` (`ocr.lingualive.local`) | `ap-southeast-1` | `UNKNOWN` | [infra/aws/platform.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/platform.yaml#L58-L62), [infra/aws/services.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/services.yaml#L18-L27) | Định tuyến nội bộ từ `api` sang `http://ocr.lingualive.local:8080` trong VPC | **Có** | `aws servicediscovery list-namespaces --region ap-southeast-1 --profile lingualive-readonly` |
| **SSM Parameter Store** | `/lingualive/dev/cursor-secret` (`Standard` String) | `ap-southeast-1` | `UNKNOWN` | [infra/aws/platform.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/platform.yaml#L140-L148) | Lưu khóa `CURSOR_SECRET` miễn phí ($0) thay thế cho Secrets Manager ($0.40/tháng) | **Có** (Không đọc giá trị thực khi audit) | `aws ssm describe-parameters --region ap-southeast-1 --profile lingualive-readonly` |
| **Secrets Manager / KMS** | Secret cũ từ bản `platform.yaml` trước khi chuyển sang SSM | `ap-southeast-1` | `UNKNOWN` | Lịch sử commit `5e930a0` dùng `AWS::SecretsManager::Secret` (gây phát sinh KMS grants trong CloudTrail) | Đã được thay bằng SSM Parameter Store trong [platform.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/platform.yaml#L140-L148) để tránh tốn phí | **Không** (Nên kiểm tra xem còn tồn tại hay đang `PendingDeletion`) | `aws secretsmanager list-secrets --region ap-southeast-1 --profile lingualive-readonly` |
| **CloudFront** | Distribution `lingualive-dev` + Function `lingualive-dev-spa-rewrite` | Global (`us-east-1` control plane) | `UNKNOWN` | [infra/aws/frontend.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/frontend.yaml#L58-L98) | Phân phối HTTPS cho frontend (`/*`) và reverse-proxy `/api/*` về ALB kèm `X-Origin-Verify` | **Có** (Rất quan trọng vì cung cấp HTTPS miễn phí mà không cần mua tên miền) | `aws cloudfront list-distributions --profile lingualive-readonly` |
| **ACM Certificates** | Chứng chỉ ACM (nếu từng tạo thử) | `ap-southeast-1` / `us-east-1` | `UNKNOWN` | Quan sát CloudTrail của người dùng | Cấp chứng chỉ SSL cho custom domain (không bắt buộc nếu dùng domain `*.cloudfront.net`) | Tùy thuộc bạn có tên miền riêng không | `aws acm list-certificates --region ap-southeast-1 --profile lingualive-readonly` |
| **EC2 Instances / Elastic IP / NAT Gateway** | EC2 / EIP / NAT (nếu từng tạo ngoài stack) | `ap-southeast-1` | `UNKNOWN` | Kiểm tra phòng ngừa phát sinh chi phí ngầm | Không nằm trong bộ 4 file CloudFormation Fargate hiện tại | Cần kiểm tra để tránh tính phí ngầm | `aws ec2 describe-instances --region ap-southeast-1 --profile lingualive-readonly` |
| **API Gateway / Chime SDK** | REST / WebSocket API / Chime Meetings | `ap-southeast-1` | `UNKNOWN` (Chưa có trong IaC hiện tại) | Kiến trúc mục tiêu ban đầu ([decisions.md](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/contracts/decisions.md)) | Đồng bộ WebSocket / gọi video Chime (hiện đã chuyển sang đồng bộ HTTP polling + ghi hình trình duyệt miễn phí) | Không bắt buộc cho bản triển khai hiện tại | `aws apigatewayv2 get-apis --region ap-southeast-1 --profile lingualive-readonly` |

---

## 3. Phân tích dấu vết CloudTrail bạn đã quan sát (Bước 2)

Dựa trên các sự kiện CloudTrail bạn đã ghi nhận (`CloudFormation CreateChangeSet/ExecuteChangeSet`, `Cognito InitiateAuth`, `EC2 Security Groups/Network Interfaces`, `Elastic Load Balancing`, `ACM certificates`, `KMS grants`, `Service Discovery`) đối chiếu với lịch sử Git commit `5e930a0 aws` trong repo:

1. **Vì sao có `CloudFormation CreateChangeSet/ExecuteChangeSet`?**
   - Thành viên trong nhóm đã từng chạy `aws cloudformation deploy` cho các template trong `infra/aws/` (`base.yaml`, `platform.yaml`, và có thể cả `services.yaml` / `frontend.yaml`).
2. **Vì sao có `Cognito InitiateAuth`?**
   - User Pool (`lingualive-dev`) và App Client trong `infra/aws/base.yaml` đã từng được tạo và thử nghiệm đăng nhập thực tế.
3. **Vì sao có `EC2 Security Groups/Network Interfaces`, `Elastic Load Balancing`, và `Service Discovery`?**
   - Stack `platform.yaml` tạo 3 Security Groups (`AlbSg`, `ApiSg`, `OcrSg`), 1 Application Load Balancer (`Alb` — tự động gắn ENI trong các subnet), và 1 Cloud Map Private DNS Namespace (`lingualive.local`). Nếu `services.yaml` cũng từng chạy, ECS Fargate tasks (`awsvpc`) cũng gắn thêm ENI.
4. **Vì sao có `KMS grants`?**
   - Trong phiên bản `infra/aws/platform.yaml` ở commit `5e930a0`, `CursorSecret` được khai báo là `AWS::SecretsManager::Secret` (dùng KMS để mã hóa secret và cấp KMS grant cho `ExecutionRole`), đồng thời `AssetsBucket` / `SiteBucket` / `ECR` cũng sử dụng mã hóa.
5. **Lưu ý quan trọng:**
   - Sự xuất hiện trong CloudTrail **chỉ chứng minh tài nguyên đã từng được tạo/gọi**, **không** chứng minh tài nguyên hiện còn sống hay đã bị `DeleteStack`. Ngay khi bạn cấu hình xong profile `lingualive-readonly`, chúng ta sẽ chạy bộ lệnh `describe-stacks` và `lookup-events` để xác nhận chính xác tài nguyên nào còn sống và tài nguyên nào đã xóa.
