# Báo cáo 3 — Kế hoạch Triển khai AWS (AWS Deployment Plan)

> [!IMPORTANT]
> **CHỈ LÀ KẾ HOẠCH (READ-ONLY AUDIT).** Chưa thực hiện bất kỳ lệnh tạo/sửa/deploy nào lên AWS. Mọi bước dưới đây chỉ được phép chạy sau khi bạn cấu hình profile kiểm tra, xem xét kết quả kiểm kê thực tế và phê duyệt rõ ràng từng bước.

---

## Tổng quan Kiến trúc Triển khai (Tận dụng tối đa IaC sẵn có trong `infra/aws/`)

Hệ thống được chia thành 4 CloudFormation Stacks tại Region `ap-southeast-1` (Singapore):

```
[Trình duyệt Người dùng]
       │ HTTPS
       ▼
[CloudFront Distribution] (Stack 3: frontend.yaml)
  ├── /*      ──► [S3 SiteBucket: lingualive-dev-web-<AccountId>] (Gói build React/Vite)
  └── /api/*  ──► [ALB Public HTTP + Header X-Origin-Verify]      (Stack 2: platform.yaml)
                         │
                         ▼
                  [ECS Fargate: ApiService (port 8081)]           (Stack 4: services.yaml)
                    ├── Xác thực JWT RS256 ──► [Cognito UserPool] (Stack 1: base.yaml)
                    ├── Lưu/đọc dữ liệu   ──► [DynamoDB Table]    (Stack 1: base.yaml)
                    ├── Presigned PUT/GET ──► [S3 AssetsBucket]   (Stack 1: base.yaml)
                    └── Gọi OCR nội bộ    ──► [ECS Fargate: OcrService (http://ocr.lingualive.local:8080)]
```

---

## Bước 1 — Xác nhận Identity, Cấu hình `lingualive-readonly` và Kiểm kê Thực tế

### 1. Điều kiện tiên quyết
- Bạn có quyền truy cập vào AWS Console của tài khoản nhóm hoặc có sẵn Access Key của IAM User/Role chỉ đọc (`ReadOnlyAccess`).

### 2. Tài nguyên cần sử dụng
- AWS IAM User hoặc Role có gắn managed policy `arn:aws:iam::aws:policy/ReadOnlyAccess` (không dùng tài khoản Root).
- AWS CLI v2 trên máy MacBook.

### 3. File / Config liên quan
- Cấu hình cục bộ tại `~/.aws/config` và `~/.aws/credentials` (do bạn tự thiết lập qua lệnh `aws configure --profile lingualive-readonly`).

### 4. Cách thực hiện và kiểm tra thành công
Bạn chạy lệnh sau trên terminal của máy MacBook để tạo profile `lingualive-readonly`:

```bash
aws configure --profile lingualive-readonly
# AWS Access Key ID: <nhập key của IAM user/role readonly>
# AWS Secret Access Key: <nhập secret key>
# Default region name: ap-southeast-1
# Default output format: json
```

Sau đó xác minh:

```bash
aws sts get-caller-identity --profile lingualive-readonly
```

- **Tiêu chí thành công:** Trả về JSON có `Account`, `UserId`, và `Arn` là IAM User/Role (không phải `:root`). Sau khi bước này thành công, báo lại để agent chạy lượt kiểm kê thực tế (`list-stacks`, `list-tables`, `list-buckets`, `describe-repositories`, `describe-clusters`, `lookup-events`) nhằm xác nhận tài nguyên nào đã tồn tại sẵn trên AWS và không cần tạo lại.

### 5. Rủi ro
- Nếu dùng nhầm credentials có quyền `AdministratorAccess` cho profile `lingualive-readonly`: giảm tính an toàn trong bước audit. Nên tách riêng `lingualive-readonly` (chỉ đọc) và profile deploy riêng khi bạn thực sự muốn deploy.

### 6. Ước lượng chi phí
- **$0.00** (IAM và các lệnh `sts`/`describe`/`list` không phát sinh chi phí).

### 7. Những hành động cần bạn phê duyệt
- Bạn tự cấu hình `aws configure --profile lingualive-readonly` trên máy và cho phép agent chạy lại bộ lệnh kiểm kê Read-Only.

---

## Bước 2 — Chuẩn bị Hạ tầng Nền tảng Còn thiếu (`base.yaml` & `platform.yaml`)

### 1. Điều kiện tiên quyết
- Hoàn thành Bước 1, xác định rõ stack `lingualive-dev-base` và `lingualive-dev-platform` đã tồn tại hay chưa, đồng thời lấy được `VpcId` và danh sách `SubnetIds` (tối thiểu 2 public subnets thuộc 2 Availability Zones tại `ap-southeast-1`).

### 2. Tài nguyên cần sử dụng
- **Stack 1 (`lingualive-dev-base`):**
  - `AppTable`: DynamoDB Table `lingualive-dev-app` (`PAY_PER_REQUEST`, GSI `gsi1`)
  - `AssetsBucket`: S3 Bucket `lingualive-dev-sg-assets-<AccountId>`
  - `UserPool` & `UserPoolClient`: Cognito `lingualive-dev`
- **Stack 2 (`lingualive-dev-platform`):**
  - ECR Repositories: `lingualive-dev-api`, `lingualive-dev-ocr`
  - ECS Cluster: `lingualive-dev`
  - CloudWatch Log Groups: `/lingualive/dev/api`, `/lingualive/dev/ocr`
  - Cloud Map Namespace: `lingualive.local`
  - Security Groups: `AlbSg`, `ApiSg`, `OcrSg`
  - Application Load Balancer (`Alb`), Target Group (`ApiTargetGroup`), Listener & Rule (`X-Origin-Verify`)
  - SSM Parameter: `/lingualive/dev/cursor-secret`
  - IAM Roles: `ExecutionRole`, `ApiTaskRole`

### 3. File / Config liên quan
- [infra/aws/base.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/base.yaml)
- [infra/aws/platform.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/platform.yaml)

### 4. Cách kiểm tra thành công
- `aws cloudformation describe-stacks --stack-name lingualive-dev-base` và `lingualive-dev-platform` đạt `CREATE_COMPLETE` hoặc `UPDATE_COMPLETE`.
- Lấy được các Outputs: `TableName`, `BucketName`, `UserPoolId`, `UserPoolClientId`, `ApiRepoUri`, `OcrRepoUri`, `AlbDns`.

### 5. Rủi ro
- **Trùng tên tài nguyên nếu tạo mới trên tài khoản đã từng tạo lẻ:** Nếu bảng `lingualive-dev-app` hoặc bucket `lingualive-dev-sg-assets-<AccountId>` đã tồn tại ngoài stack (hoặc thuộc stack tên khác), CloudFormation sẽ báo `AlreadyExists`. Vì vậy **bắt buộc phải kiểm kê ở Bước 1 trước** để tái sử dụng đúng stack tên cũ.

### 6. Ước lượng chi phí
- `base.yaml` (DynamoDB On-Demand, S3, Cognito): **$0.00** trong ngưỡng Free Tier.
- `platform.yaml`: SSM Parameter Store **$0.00**; ALB nằm trong 750 giờ/tháng Free Tier (nếu tài khoản còn hiệu lực Free Tier 12 tháng đầu) hoặc tính theo giờ ALB + LCU nếu vượt/hết Free Tier.

### 7. Những hành động cần bạn phê duyệt
- Phê duyệt việc giữ nguyên stack cũ (nếu đã có) hoặc chạy `aws cloudformation deploy` cho `base.yaml` và `platform.yaml`.

---

## Bước 3 — Khởi tạo & Cấu hình Database / Storage (`DynamoDB` & `S3`)

### 1. Điều kiện tiên quyết
- Stack `base.yaml` và `frontend.yaml` đã có thông tin `TableName`, `BucketName`, và `SiteDomain` (`https://<id>.cloudfront.net`).

### 2. Tài nguyên cần sử dụng
- Bảng DynamoDB `lingualive-dev-app`
- S3 Bucket `lingualive-dev-sg-assets-<AccountId>`

### 3. File / Config liên quan
- [infra/aws/base.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/base.yaml#L69-L75) (`CorsConfiguration.CorsRules.AllowedOrigins`)
- [application-backend/src/lingualive_api/persistence/dynamo_aws.py](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/application-backend/src/lingualive_api/persistence/dynamo_aws.py)
- [application-backend/src/lingualive_api/persistence/s3.py](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/application-backend/src/lingualive_api/persistence/s3.py)

### 4. Cách kiểm tra thành công
- `aws dynamodb describe-table --table-name lingualive-dev-app` trả về `TableStatus: ACTIVE`, có đủ `pk` (HASH), `sk` (RANGE) và GSI `gsi1` (`gsi_pk`, `gsi_sk` ở trạng thái `ACTIVE`).
- `aws s3api get-bucket-cors --bucket lingualive-dev-sg-assets-<AccountId>` chứa `https://<SiteDomain>` trong `AllowedOrigins` cho phép `PUT` và `GET`.

### 5. Rủi ro
- Nếu quên cập nhật `FrontendOrigin=https://<SiteDomain>` cho `AssetsBucket` trong `base.yaml`, trình duyệt sẽ bị lỗi CORS ngay khi `PUT` ảnh frame lên presigned URL S3.

### 6. Ước lượng chi phí
- **$0.00** (Trong hạn mức Free Tier: 25 GB DynamoDB, 5 GB S3 Standard; `frames/` tự xóa sau 1 ngày).

### 7. Những hành động cần bạn phê duyệt
- Phê duyệt cập nhật parameter `FrontendOrigin` của stack `base` sau khi có domain CloudFront, và xác nhận có cần migrate dữ liệu từ `application-backend/.local-data/` lên DynamoDB/S3 cloud hay bắt đầu với bảng sạch.

---

## Bước 4 — Build & Deploy Application Backend (`application-backend`)

### 1. Điều kiện tiên quyết
- Đã có ECR repository `lingualive-dev-api` (`ApiRepoUri`) từ `platform.yaml`.
- Docker Desktop đang chạy trên máy MacBook.

### 2. Tài nguyên cần sử dụng
- ECR Repository `lingualive-dev-api`
- ECS Task Definition `lingualive-dev-api` & ECS Service `api` (Fargate `512` CPU / `1024` MB RAM)

### 3. File / Config liên quan
- [application-backend/Dockerfile](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/application-backend/Dockerfile)
- [.dockerignore](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/.dockerignore)
- [infra/aws/services.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/services.yaml#L64-L115)

### 4. Cách kiểm tra thành công
- Build image với cờ kiến trúc **`--platform linux/amd64`** từ thư mục gốc của repo:
  ```bash
  docker buildx build --platform linux/amd64 -f application-backend/Dockerfile -t <ApiRepoUri>:latest --push .
  ```
- Sau khi cập nhật `services.yaml`, kiểm tra ECS Service `api` đạt `runningCount == desiredCount (1)` và Target Group `ApiTargetGroup` báo target `healthy` tại `/health/live`.

### 5. Rủi ro
- **Sai kiến trúc CPU (`arm64` vs `amd64`):** Máy MacBook dùng chip Apple Silicon (`arm64`), nếu chạy `docker build` không có `--platform linux/amd64`, ECS Fargate sẽ báo lỗi `CannotStartContainerError / exec format error`.
- **Thời gian build lần đầu:** Bước `RUN python -B tools/integration/prepare_lexicon.py --download ...` trong `Dockerfile` tải JMdict, CC-CEDICT, Tatoeba và model dịch Anh→Việt (~65 MB), mất khoảng 2–4 phút khi build.

### 6. Ước lượng chi phí
- ECR: Miễn phí trong hạn mức 500 MB Free Tier (nên giữ tối đa 1–2 image).
- ECS Fargate (`0.5 vCPU`, `1 GB RAM`): Tính theo giây khi `ApiDesiredCount=1`. Có thể chỉnh `ApiDesiredCount=0` khi không sử dụng để chi phí = $0.

### 7. Những hành động cần bạn phê duyệt
- Phê duyệt build & push Docker image `lingualive-dev-api` lên ECR và khởi chạy ECS service `api`.

---

## Bước 5 — Build & Deploy OCR Service (`meikipop-ocr-server`)

### 1. Điều kiện tiên quyết
- Đã có ECR repository `lingualive-dev-ocr` (`OcrRepoUri`) và Cloud Map namespace `lingualive.local` từ `platform.yaml`.

### 2. Tài nguyên cần sử dụng
- ECR Repository `lingualive-dev-ocr`
- Cloud Map Service `ocr.lingualive.local`
- ECS Task Definition `lingualive-dev-ocr` & ECS Service `ocr` (Fargate `2048` CPU / `4096` MB RAM)

### 3. File / Config liên quan
- [meikipop-ocr-server/Dockerfile.ecs](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/meikipop-ocr-server/Dockerfile.ecs)
- [meikipop-ocr-server/src/meikipop_ocr_server/ocr/providers/meikiocr/provider.py](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/meikipop-ocr-server/src/meikipop_ocr_server/ocr/providers/meikiocr/provider.py)
- [infra/aws/services.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/services.yaml#L18-L63)

### 4. Cách kiểm tra thành công
- Build image với `--platform linux/amd64` từ thư mục gốc của repo:
  ```bash
  docker buildx build --platform linux/amd64 -f meikipop-ocr-server/Dockerfile.ecs -t <OcrRepoUri>:latest --push .
  ```
- Kiểm tra CloudWatch Logs `/lingualive/dev/ocr` báo `meikiocr (local) initialized successfully` và container healthcheck `http://localhost:8080/health` đạt `HEALTHY`.
- Kiểm tra DNS nội bộ `ocr.lingualive.local` có bản ghi `A` trỏ tới private IP của task `ocr`.

### 5. Rủi ro
- Task `ocr` dùng `2048` CPU (2 vCPU) và `4096` MB (4 GB RAM) — đây là thành phần tiêu tốn tài nguyên Fargate lớn nhất.
- Hiện tại `services.yaml` chỉ chạy OCR tiếng Nhật (`meikiocr`); nếu muốn bật thêm OCR tiếng Trung (`rapidocr`), cần xác nhận trước khi sửa `services.yaml`.

### 6. Ước lượng chi phí
- ECS Fargate (`2 vCPU`, `4 GB RAM`): Tính theo giây khi `OcrDesiredCount=1`. Khuyến nghị đặt `OcrDesiredCount=0` khi nhóm không test/demo để tiết kiệm ngân sách/credit.

### 7. Những hành động cần bạn phê duyệt
- Phê duyệt build & push Docker image `lingualive-dev-ocr`, xác nhận cấu hình CPU/RAM (`2048/4096` hay giảm xuống `1024/2048`) và phạm vi ngôn ngữ OCR trên cloud (chỉ tiếng Nhật hay cả Nhật + Trung).

---

## Bước 6 — Kết nối Authentication (Cognito), CloudFront → ALB & Đồng bộ CORS

### 1. Điều kiện tiên quyết
- Stack `base`, `platform`, `frontend` đã có `UserPoolId`, `UserPoolClientId`, `AlbDns`, và `SiteDomain`.

### 2. Tài nguyên cần sử dụng
- Cognito User Pool `lingualive-dev` & App Client
- CloudFront Distribution (`frontend.yaml`)
- ALB Listener Rule kiểm tra `X-Origin-Verify` (`platform.yaml`)
- ECS Service `api` (`services.yaml`)

### 3. File / Config liên quan
- [infra/aws/frontend.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/frontend.yaml#L74-L98)
- [infra/aws/services.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/services.yaml#L79-L89)
- [infra/aws/base.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/base.yaml#L69-L75)

### 4. Cách kiểm tra thành công
- `curl -i https://<SiteDomain>/api/v1/me` trả về `401 Unauthorized` kèm JSON envelope chuẩn của backend (`{"error":{"code":"AUTH_REQUIRED",...}}`) — chứng tỏ CloudFront đã gắn `X-Origin-Verify` hợp lệ và chuyển tiếp thành công vào container `api`.
- Gọi trực tiếp `curl -i http://<AlbDns>/api/v1/me` (không có header `X-Origin-Verify`) trả về `403 Forbidden` từ ALB.

### 5. Rủi ro
- Nếu `OriginSecret` truyền vào `platform.yaml` và `frontend.yaml` không khớp nhau, ALB sẽ trả `403 Forbidden` cho mọi request `/api/*`.
- Nếu `FrontendOrigin` truyền vào `base.yaml` và `services.yaml` không phải là `https://<SiteDomain>`, trình duyệt sẽ bị chặn CORS (`403 FORBIDDEN: Origin is not allowed`).

### 6. Ước lượng chi phí
- **$0.00** (Cognito < 50.000 MAU và CloudFront < 1 TB / 10M requests hoàn toàn miễn phí).

### 7. Những hành động cần bạn phê duyệt
- Phê duyệt cập nhật parameter `FrontendOrigin=https://<SiteDomain>` cho `base.yaml` và `services.yaml`.

---

## Bước 7 — Build & Deploy Frontend (`S3` + `CloudFront`)

### 1. Điều kiện tiên quyết
- Đã có `UserPoolId`, `UserPoolClientId` (từ `base.yaml`), `SiteBucketName` và `DistributionId` (từ `frontend.yaml`).

### 2. Tài nguyên cần sử dụng
- S3 Bucket `lingualive-dev-web-<AccountId>`
- CloudFront Distribution (`DistributionId`)

### 3. File / Config liên quan
- [src/api/auth.ts](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/src/api/auth.ts)
- [src/api/learning.ts](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/src/api/learning.ts)
- [infra/aws/frontend.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/frontend.yaml)

### 4. Cách kiểm tra thành công
- Build frontend với biến môi trường Cognito (không ghi đè file `.env` local):
  ```bash
  VITE_API_MODE=real \
  VITE_AUTH_MODE=cognito \
  VITE_API_BASE_URL=/api/v1 \
  VITE_COGNITO_USER_POOL_ID=<UserPoolId> \
  VITE_COGNITO_CLIENT_ID=<UserPoolClientId> \
  pnpm build
  ```
- Đồng bộ `dist/` lên S3 và invalidate cache CloudFront:
  ```bash
  aws s3 sync dist/ s3://<SiteBucketName>/ --delete
  aws cloudfront create-invalidation --distribution-id <DistributionId> --paths "/*"
  ```
- Mở `https://<SiteDomain>` trên trình duyệt, trang đăng nhập LinguaLive hiển thị qua HTTPS xanh, không có lỗi console.

### 5. Rủi ro
- Nếu chạy `pnpm build` mà thiếu `VITE_AUTH_MODE=cognito` và `VITE_COGNITO_USER_POOL_ID` / `VITE_COGNITO_CLIENT_ID`, bundle frontend sẽ gọi `/local-auth/*` thay vì Cognito SDK, trong khi `/local-auth/*` không được cấu hình trên CloudFront CacheBehaviors (chỉ `/api/*` được chuyển về ALB).

### 6. Ước lượng chi phí
- **$0.00** (Dung lượng `dist/` chỉ ~610 KB; 1.000 đường dẫn CloudFront invalidation đầu tiên mỗi tháng miễn phí).

### 7. Những hành động cần bạn phê duyệt
- Phê duyệt chạy `aws s3 sync` và `aws cloudfront create-invalidation`.

---

## Bước 8 — Kiểm thử Nghiệm thu các Luồng Thực (End-to-End Smoke Tests)

### 1. Điều kiện tiên quyết
- Toàn bộ Bước 1–7 đã hoàn tất.

### 2. Tài nguyên cần sử dụng
- Trình duyệt truy cập `https://<SiteDomain>`

### 3. File / Config liên quan
- Không sửa file; kiểm thử trực tiếp trên giao diện người dùng.

### 4. Cách kiểm tra thành công
1. **Luồng Đăng ký / Đăng nhập Cognito:** Đăng ký tài khoản mới → nhận mã xác thực qua email → xác nhận → đăng nhập thành công → `GET /api/v1/me` tự động khởi tạo Profile trên DynamoDB.
2. **Luồng Học cá nhân (Solo OCR + Tra từ + Lưu từ):** Chọn video → bấm **Nhận dạng chữ** → trình duyệt xin presigned PUT URL → upload frame lên S3 `AssetsBucket` → tạo OCR job → worker gọi `ocr.lingualive.local:8080` → trả về câu phụ đề (không lặp câu trùng, khung phiên âm cuộn dọc mượt) → trỏ chuột vào chữ hiện pop-up ngay dưới chữ → bấm `+` lưu từ vào thư viện và ôn tập thẻ.
3. **Luồng Phòng học nhóm (Group Room + Ghi hình):** Tạo phòng → mở tab ẩn danh bằng tài khoản thứ 2 nhập mã 8 ký tự tham gia phòng → kiểm tra đồng bộ OCR / từ vựng chung và nút **Ghi hình buổi học** tải file `.webm` cho cả chủ phòng lẫn thành viên.

### 5. Rủi ro
- Giới hạn gửi email mặc định của Cognito là 50 email/ngày; không chạy script tạo tài khoản hàng loạt khi test.

### 6. Ước lượng chi phí
- **$0.00** cho vài chục frame kiểm thử.

### 7. Những hành động cần bạn phê duyệt
- Xác nhận nghiệm thu sau khi kiểm thử trên trình duyệt.

---

## Bước 9 — Giám sát (Monitoring), Tiết kiệm Chi phí và Quy trình Rollback

### 1. Điều kiện tiên quyết
- Hệ thống đã vận hành trên `ap-southeast-1`.

### 2. Tài nguyên cần sử dụng
- CloudWatch Log Groups: `/lingualive/dev/api`, `/lingualive/dev/ocr`
- ECS Services: `api`, `ocr`
- AWS Budgets (tùy chọn trên AWS Console)

### 3. File / Config liên quan
- [infra/aws/platform.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/platform.yaml)
- [infra/aws/services.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/services.yaml)
- [infra/aws/monitoring.yaml](file:///Users/ducen/VScode/Video%20Stream%20Language%20Learning/infra/aws/monitoring.yaml)

### 4. Cách kiểm tra thành công & Quy trình Rollback
- **Theo dõi log lỗi:**
  ```bash
  aws logs tail /lingualive/dev/api --since 30m --region ap-southeast-1 --profile lingualive-readonly
  aws logs tail /lingualive/dev/ocr --since 30m --region ap-southeast-1 --profile lingualive-readonly
  ```
- **Rollback khi bản build mới gặp lỗi:**
  - Với Frontend: Chạy lại `aws s3 sync` từ bản build trước + `create-invalidation`.
  - Với Backend / OCR: Cập nhật parameter `ApiImage` / `OcrImage` về digest image liền trước trong ECR (ECR giữ sẵn 5 bản gần nhất).
- **Tạm dừng Compute để tiết kiệm 100% chi phí Fargate khi chưa cần demo:**
  - Cập nhật `ApiDesiredCount=0` và `OcrDesiredCount=0` trên ECS Service (dữ liệu trong DynamoDB, S3, Cognito và cấu hình CloudFront vẫn được giữ nguyên 100%). Khi cần demo, đặt lại `DesiredCount=1`, hệ thống khởi động lại trong ~60 giây.

### 5. Rủi ro
- Quên tắt Fargate tasks (`DesiredCount=1`) trong nhiều tuần khi không sử dụng sẽ tiêu tốn credit/chi phí Fargate.

### 6. Ước lượng chi phí
- Khi `DesiredCount=0`: Fargate = **$0.00**.

### 7. Những hành động cần bạn phê duyệt
- Phê duyệt chính sách bật/tắt `DesiredCount` của ECS Fargate ngoài giờ demo.
