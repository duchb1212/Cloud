# Nhóm 5 — OCR thật, frame pipeline và tích hợp giao diện

Ngày: 13/11/2026. Owner: Nguyễn Tài Đức. Trạng thái: **LOCAL_IMPLEMENTED / READY_FOR_MANUAL_REVIEW**, chưa nghiệm thu deployment hoặc UI browser tự động. Tiếp nối [API nhóm 4](GROUP-04-APPLICATION-API.md), ứng với OC-01…OC-06/G2 của kế hoạch gốc; không phải G5 lưu trữ trong cách đánh số cũ.

Đã có nhận dạng thật bằng CPU local cho **Nhật và Trung**, qua application API/worker/database/object store. Không dùng AWS/Docker, không gửi video/ảnh người học tới Google Lens hay API OCR bên ngoài. Chỉ tải package/model ở bước setup; runtime Nhật chạy HF_HUB_OFFLINE=1, Trung dùng model có sẵn trong wheel. Không coi model test là kết quả tra từ/dịch/ASR.

Public/raw contracts giữ nguyên `0.1.0-draft.1`, DRAFT. Các lựa chọn provider/port dưới là cấu hình triển khai local, không tự approve D11/D12 hoặc chọn region/cloud infrastructure.

## Kiến trúc đang chạy — local draft

```mermaid
flowchart LR
  FE[React: video hoặc screen] -->|JPEG/PNG frame| API[App API 8081 qua Vite 8443]
  API --> DB[(DynamoDB Local 8000: session/source/job/manifest)]
  API --> OBJ[(Local object store: frame và OCR JSON)]
  DB --> W[Durable polling worker trong API process]
  W --> JA[MeikiOCR CPU Nhật 8080]
  W --> ZH[RapidOCR PP-OCR CPU Trung 8083]
  JA -->|raw schema gốc| W
  ZH -->|raw schema gốc| W
  W --> OBJ
  W --> DB
  API -->|job polling và result reference| FE
```

OCR là đọc chữ trong ảnh. Cách đọc, POS, lemma, nghĩa và dịch câu cần lexicon/translation ở nhóm sau. Nguồn thật không dùng popup/catalog mẫu để giả làm dữ liệu từ điển mới.

## Luồng Solo

1. Người học đăng nhập, tạo/tiếp tục phiên, chọn video hoặc chia sẻ màn hình. Video ở trình duyệt, không upload nguyên file.
2. Bấm **Nhận dạng chữ**. FE đăng ký source UUID + kích thước/duration, server cấp source_index và session version mới. Chưa bấm thì chỉ preview, không chụp/gửi frame.
3. Canvas chụp nội dung video thực, resize giữ tỷ lệ với cạnh dài tối đa 1600, tối đa 4 triệu pixel và 1 MiB/frame. JPEG giảm quality nếu cần; từ chối canvas/video không đọc được, không thay bằng ảnh mẫu.
4. Tạo upload metadata → PUT bytes theo capability ngắn hạn → tạo job. Frame có session_id/source_id/frame_id/frame_index/media_time_ms/captured_at xuyên suốt. Một client chỉ có một frame đang xử lý; không OCR mọi video frame.
5. Worker nhận job từ DB, claim bằng lease/fencing, gọi HTTP `/ocr` của provider tương ứng session.language. Chỉ nhận schema raw hợp lệ và tọa độ normalized hợp lệ; lỗi provider tách khỏi paragraphs rỗng.
6. Ghi immutable PublicResult JSON và object reference, result manifest, job succeeded, seq/version session trong transaction. FE poll job rồi lấy `/results/{result_id}`; không nhận binary frame qua Gateway WS.
7. Overlay bù letterbox/pillarbox theo `object-fit: contain`; panel có chữ thật và mốc video. Chữ dọc giữ is_vertical. Overlay quá xa mốc đang xem được ẩn, không gắn chữ cũ lên scene khác.
8. Kết thúc phiên → History → chi tiết buổi học để đọc OCR đã lưu. DB giữ metadata/index; file OCR JSON nằm trong object store. Chưa có video playback/recording.

## Giới hạn, lỗi và phục hồi

| Tình huống | Hành vi |
| --- | --- |
| No text | Job succeeded, result_id thật, paragraphs=[]; không đổi thành provider error |
| Ảnh hỏng/khác metadata/type/size | 422/415/413 phù hợp; không gọi model |
| Upload capability | HMAC header, thời hạn 120 giây, scope upload/source/session; không nhét access token vào URL hoặc lưu URL trong idempotency |
| Queue | Một job active mỗi session, bound bằng DB slot/CAS; 429 nếu bận, FE bỏ frame và chờ thay vì tích queue vô hạn |
| Job | Deadline 60 giây, lease 30 giây, tối đa 3 claims khi phục hồi; server/provider timeout 20 giây, poll có giới hạn |
| Dừng/khởi động lại worker | Job queued và processing nằm trong DB; worker mới nhận queued hoặc lease hết hạn; worker cũ không commit được sau đổi lease |
| Source change/end | Không nhận frame nguồn cũ; worker kiểm lại trước commit và fail STALE_SOURCE. FE abort request/timer và bỏ result không khớp source/frame/job |
| Duplicate | Idempotency + unique source/frame job; cùng frame không sinh kết quả/provider call trùng trong luồng retry đã kiểm |
| Out-of-order | frame_index tăng trong từng source; frame cũ trả 409 reason=out_of_order_frame. Seek video vẫn dùng index mới, media_time_ms có thể lùi |
| Frame/source resize | Dừng OCR và yêu cầu bấm lại để đăng ký source mới; không áp box theo kích thước cũ. Screen timeline không reset khi chỉ stop/start cùng source |
| Mất mạng/provider busy/timeout | Hiện lỗi hoặc backoff có giới hạn; không fallback dummy/mock. Native inference timeout vẫn giữ slot đến khi thread kết thúc, không chồng scan trên shared provider |
| Rời phòng/logout | Dừng capture, timer, request và media. Frame đã gửi có thể xử lý xong; không hứa hủy được native inference đang chạy |

Expiry upload là **hạn quyền truy cập**, không phải bảo đảm file ảnh đã được xóa khỏi đĩa. Cleanup/retention raw frames, orphan objects và TTL vật lý vẫn ở bước lưu trữ/production sau. Chưa có distributed queue, AWS callback, Chime hoặc load test nhiều máy. Các giới hạn local là tham số triển khai, chưa là SLA D12 được duyệt.

## Provider và môi trường

| Phần | Cấu hình đã kiểm |
| --- | --- |
| Backend | Python 3.12/aiohttp; thêm duy nhất Pillow 13.0.0 vào venv/lock backend để decode/validate ảnh |
| Nhật | MeikiOCR 0.3.5 + ONNX Runtime CPU; venv riêng, 30 runtime packages trong requirements-local.lock; 3 model HF pin revision + SHA-256 |
| Trung | RapidOCR ONNX Runtime 1.4.4/PP-OCRv4; venv riêng .venv-zh, 23 runtime packages trong requirements-zh.lock; 3 model bundled có SHA-256 |
| Lý do tách venv | MeikiOCR dùng opencv-python-headless, RapidOCR dùng opencv-python; tránh ghi đè cùng namespace cv2 |
| Frontend | Giữ dependency/lockfile và style cũ; thêm capture hook, API methods, geometry, overlay/panel/history. Không redesign trang |

[MeikiOCR upstream](https://github.com/rtr46/meikiocr), [RapidOCR upstream](https://github.com/RapidAI/RapidOCR), [wheel RapidOCR đã pin](https://pypi.org/project/rapidocr-onnxruntime/1.4.4/). Kiểm tra lại điều kiện sử dụng model/package khi đóng gói/phát hành; task này không đưa binary model/font vào Git hoặc phát hành sản phẩm.

Đã sửa provider server trong phạm vi task OCR mới: shared-provider admission/cleanup/timeout, byte/pixel limits, HTTP/WS errors an toàn, Origin WS/HTTP, readiness theo initialization, static demo đọc full_text/box/is_vertical. MeikiOCR đổi input RGB thành BGR đúng API library, fail startup khi thiếu model và chặn box ra ngoài ảnh. **Raw success/error field shape không đổi**. Direct `/ws` vẫn là giao thức nội bộ riêng, không trở thành AWS API Gateway WS.

## Lệnh chạy

Dependencies/model đã cài trên workspace hiện tại. Checkout mới, sau setup backend Python 3.12:

```bash
application-backend/.venv/bin/python -m pip install -r application-backend/requirements.lock
./scripts/setup-local-ocr
./scripts/setup-local-ocr-zh
```

Các setup scripts không xóa venv hiện có, chỉ cài pin tương ứng và kiểm model; không cài package toàn máy. Nhật tải model HF ở revision đã khóa. Chưa chứng nhận một OS/architecture mới từ kết quả macOS arm64 này.

Chạy từng service trong terminal riêng, không start bản thứ hai trên cổng đang dùng:

```bash
./scripts/dev-db         # 127.0.0.1:8000
./scripts/dev-ocr        # 127.0.0.1:8080, Nhật
./scripts/dev-ocr-zh     # 127.0.0.1:8083, Trung
./scripts/dev-local-api  # 127.0.0.1:8081, 26 public handlers + worker
pnpm dev --host 127.0.0.1 --port 8443
```

Mở http://127.0.0.1:8443. App flags: OCR_ENABLED=0/1; OCR_SERVICE_URL=loopback origin; OCR_CHINESE_SERVICE_URL optional. Wrapper dev-local-api bật OCR và mặc định Chinese endpoint 8083; `OCR_ENABLED=0 ./scripts/dev-local-api` vẫn chạy API metadata khi không cần model. Không có mock/real fallback.


## Sử dụng giao diện

Đăng nhập, chọn ngôn ngữ học Nhật/Trung rồi vào Học một mình → Chọn nguồn → Mở video hoặc chia sẻ màn hình → Nhận dạng chữ. OCR hiện chữ thật trong panel/overlay; kết thúc phiên rồi mở Lịch sử để xem văn bản đã lưu. Tra từ/dịch thật và lưu từ mới qua lexicon là phần việc tiếp theo; không dùng nghĩa mẫu như output model.

Khi chuyển AWS cần adapter storage/worker/Cognito và kiểm riêng IAM, retention, tải thực. Frontend hiện chặn upload ngoài loopback nên không chỉ đổi một URL thành signed S3 PUT.
