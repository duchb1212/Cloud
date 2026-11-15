# LinguaLive application backend

Python 3.12 + aiohttp, chạy local tại 127.0.0.1:8081. Hiện có **42/50 public handlers**, local password auth, DynamoDB Local/object storage, OCR worker và lexicon Nhật/Trung thật. Public contract **0.1.0-draft.1 / DRAFT** giữ nguyên; chưa deploy AWS, Cognito, Chime hoặc recording.

## Chạy cùng frontend và OCR

Từ root repository trên macOS đã cài dependencies:

```bash
./scripts/dev-local start
./scripts/dev-local status
./scripts/dev-local logs
```

Web: http://127.0.0.1:8443/. [Local setup](../docs/LOCAL-SETUP.md) mô tả launchd, ports, cài đặt máy mới và dữ liệu. Stop bằng ./scripts/dev-local stop khi cần; không chạy thêm API/DB trên cổng đã được quản lý.

Nếu chỉ chạy API riêng, sau khi DB/provider cần thiết đã chạy và cổng API chưa bị chiếm:

```bash
./scripts/dev-local-api
# API metadata/auth không cần OCR worker:
OCR_ENABLED=0 ./scripts/dev-local-api
```

Foundation mặc định ./scripts/dev-api tắt persistence/auth/OCR và fail closed cho phần chưa cấu hình. Kiểm config/hash không mở socket:

```bash
./scripts/dev-api --check
```

## Cài trên checkout mới

```bash
python3.12 -m venv application-backend/.venv
application-backend/.venv/bin/python -m pip install -r application-backend/requirements.lock
# Tokenizer và dữ liệu từ điển thật, chuẩn bị một lần từ root:
./scripts/setup-local-lexicon
```

[pyproject](pyproject.toml) khai báo dependency trực tiếp; [lock](requirements.lock) pin 25 packages runtime. Không copy venv giữa máy, không đổi Python toàn hệ thống. File [.env.example](.env.example) chỉ là mẫu: backend đọc biến export, không tự load dotenv. Storage/model setup xem local setup; chỉ init bảng mới, không reset database hiện có.

## Chức năng và module

| Module | Vai trò |
| --- | --- |
| src/lingualive_api/app.py, config.py, contracts.py | Startup/router, middleware, config, contract/hash/schema |
| local_auth.py, local_admin.py, local_mail.py | Password/session/refresh, tài khoản, quyền Admin và mailbox local |
| persistence/ | DynamoDB, object store, scope/revision/idempotency |
| learning.py, collections.py | Profile, từ đã lưu, review, Solo/history/stats và bộ từ |
| rooms.py | Room metadata/membership/host; chưa có meeting/media thật |
| media.py, images.py, ocr_worker.py | Source, upload, jobs/results và gọi provider thật |
| [integration.py](src/lingualive_api/integration.py), [execution.py](src/lingualive_api/execution.py) | Wiring nghiệp vụ độc lập adapter auth; chạy công việc đồng bộ qua thread boundary |
| [lexicon.py](src/lingualive_api/lexicon.py) | Sudachi/JMdict cho Nhật, CC-CEDICT cho Trung; Unicode code point offsets; tra offline |
| [shared_vocabulary.py](src/lingualive_api/shared_vocabulary.py) | Từ chung theo membership/ngôn ngữ/quyền creator và host |
| [administration.py](src/lingualive_api/administration.py) | Public Admin user/room/audit/overview/health/metrics; chỉ số chưa đo trả null |

[Phạm vi API](../docs/GROUP-04-APPLICATION-API.md), [OCR pipeline](../docs/GROUP-05-OCR-PIPELINE.md), [tài khoản](../docs/GROUP-03-AUTH-AND-AUTHORIZATION.md) và [database](../docs/GROUP-02-DATABASE-AND-STORAGE.md) giữ các quy tắc hiện có. Giao diện gọi API thật qua Vite proxy, không fallback dữ liệu mẫu khi lỗi mạng.

## HTTP và contract

- GET /health/live trả 200 khi process đang chạy; không chứng minh toàn bộ tính năng đã nghiệm thu.
- GET /health/ready có thể trả 503 vì toàn bộ hệ thống/cloud chưa sẵn sàng; không sửa thành success giả.
- /api/v1 yêu cầu identity đã xác minh; thiếu token trả 401. Public response được kiểm schema và bọc data/request_id; lỗi có envelope thống nhất.
- Headers ghi X-Data-Mode: real, version/status DRAFT. Local password token không phải Cognito JWT; provider nội bộ không phải public API.
- Startup xác minh 159 hash trong bundle, gồm docs/CT-02-INTEGRATION-GUIDE.md và fixtures. Không được chỉ copy mỗi OpenAPI hoặc xóa ví dụ khỏi package.

Chỉ response/DTO hợp lệ mới được public writer chấp nhận. IDs, UTC ISO 8601, duration_ms, Unicode code point offsets, box normalized và raw OCR field names theo [contracts](../contracts/README.md), không tự đặt schema mới ở frontend/provider.

## Dữ liệu và vận hành

Database ở .local-data/dynamodb/, object bodies ở .local-data/objects/. Dùng scripts/db-admin check hoặc inspect từ root để đọc; inspect ẩn record xác thực/idempotency. File SQLite không phải văn bản để sửa tay. Auth-admin hỗ trợ mailbox và cấp/thu hồi Admin có lý do; không có mật khẩu Admin mặc định hoặc browser tự cấp quyền.

Code, contract và model/cache cần giữ khi chạy; .local-data/.local-tools/.venv và secrets không commit. Các bộ test độc lập và báo cáo nghiệm thu cũ đã được dọn theo yêu cầu. Kiểm thử tích hợp bổ sung dùng harness riêng trong .local-data và bảng tạm, không thêm tài khoản thử vào bảng người dùng. [Điều kiện chốt contract](../docs/ACCEPTANCE.md) vẫn giữ DRAFT.

## Lexicon và giới hạn hiện tại

Đọc [cách chuẩn bị dữ liệu popup](../docs/LOCAL-SETUP.md). Nghĩa gốc từ JMdict/CC-CEDICT được giữ nguyên bằng tiếng Anh. Nghĩa Việt và bản dịch ví dụ dùng OPUS-MT/Argos en→vi 1.9 chạy CPU offline, có nhãn dịch máy; không đổi entry/sense ID gốc. Kana được chuyển thành romaji; pinyin số thành dấu thanh. Từ loại Trung do jieba phân tích theo ngữ cảnh, tách biệt với dữ liệu CC-CEDICT. Ví dụ Nhật lấy từ JMdict_e_examp/Tatoeba; ví dụ Trung từ 32.028 cặp Tatoeba/ManyThings, có ID, tác giả và giấy phép. Câu OCR đang học hiển thị riêng, không được trình bày như ví dụ từ điển. Khi nguồn thiếu, giao diện giữ trạng thái thiếu dữ liệu thật.

Sáu operation chưa triển khai: translateText (dịch câu), getMeetingCredentials, startRecording, stopRecording, getPlayback, createRealtimeTicket. Nhóm đã yêu cầu dừng mở rộng Admin/config; adminGetConfig và adminPatchConfig vẫn nằm trong contract DRAFT lịch sử nhưng không giao triển khai tiếp. Code quản lý đã có được giữ nguyên, không tự cấp quyền tài khoản. Quản lý room và từ chung đã có; mic/camera/share, chat truyền đi và video playback chưa có.
