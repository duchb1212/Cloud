# Kiểm tra và dùng chung hợp đồng API

Giữ tài liệu này vì liên quan đến hợp đồng. Trạng thái hiện tại **0.1.0-draft.1 / DRAFT**, không tự trở thành APPROVED sau khi build hoặc kiểm schema. Nguồn chuẩn: [decisions](../contracts/decisions.md), [OpenAPI](../contracts/openapi.yaml), [AsyncAPI](../contracts/asyncapi.yaml), [schemas](../contracts/schemas/) và [guide tích hợp](CT-02-INTEGRATION-GUIDE.md).

## File được giữ

Toàn bộ bundle contracts/ được giữ nguyên, gồm fixtures/examples và manifest/version/hash. Application API kiểm 159 file được pin khi startup; fixtures không được trả như dữ liệu người dùng thật. Các bộ unittest, consumer test, mock server riêng và báo cáo nghiệm thu đã được dọn theo yêu cầu ngày 14/11/2026. Các hướng dẫn chạy bộ test/mock cũ không còn áp dụng.

Giữ [entrypoint validation](../scripts/validate-contracts), [validator](../tools/contract-testing/validate.py), [schema helpers](../tools/contract-testing/contracts_core.py), [AsyncAPI adapter](../tools/contract-testing/validate-asyncapi.cjs), [requirements](../tools/contract-testing/requirements.txt) và [tool versions](../tools/contract-testing/tool-versions.json). Đây là công cụ hỗ trợ duy trì hợp đồng, không phải API sản phẩm hoặc OCR model.

## Môi trường validator

Validator cần Python cùng dependency theo requirements và Node có @asyncapi/parser 3.6.6. Dùng venv QA riêng; không cài thêm validator vào venv chạy OCR hoặc thay lockfile frontend để xử lý tác vụ này. Các công cụ từng đặt trong thư mục tạm có thể không còn; thiếu dependency phải báo SETUP_REQUIRED, không coi là schema pass.

Trỏ CT04_PYTHON đến Python đã cài requirements QA và CT04_ASYNCAPI_PARSER đến package parser hiện có, rồi chạy từ root repo:

```bash
./scripts/validate-contracts --lint-draft
./scripts/validate-contracts
```

Lint draft chỉ kiểm cấu trúc để review. Gate mặc định vẫn pending khi thiếu approval/commit SHA; không dùng lint để tuyên bố tương thích chính thức. Lượt dọn source không cài lại môi trường QA hay tự công bố full validator đã chạy lại.

| Exit | Ý nghĩa |
| --- | --- |
| 0 | Cấu trúc hợp lệ trong chế độ được chọn; không tự chứng minh tích hợp runtime |
| 1 | Schema/fixture/reference/hash hoặc compatibility không hợp lệ |
| 2 | Thiếu approval/SHA hoặc tham số CLI không hợp lệ; đọc thông báo để phân biệt |
| 3 | Thiếu dependency/executable/file cần thiết |

## Trước khi đổi API hoặc schema

```bash
./scripts/validate-contracts --lint-draft --baseline-dir /path/to/prior-checkout/contracts
```

So sánh bảo thủ phát hiện thay đổi có thể ảnh hưởng consumer; owner vẫn phải xét chiều request/response, semantics, auth, trạng thái và compatibility. Không sửa schema/fixture chỉ để làm qua kiểm tra. Raw OCR giữ full_text/is_vertical/box; public result bổ sung IDs/timeline/coordinate metadata qua adapter.

Muốn kiểm một JSON response đã capture, có thể dùng --message, --operation, --http-status; hoặc --schema cho raw OCR/lexicon. Xem --help của entrypoint để dùng đúng tham số. Không capture Bearer/refresh token, password hoặc dữ liệu cá nhân vào report được commit.

## Quy trình chốt

[Approval policy](../contracts/approval-policy.json) xác định owner hiện tại là Nguyễn Tài Đức. Policy không tự approve snapshot cũ. Release tiếp theo cần approvals/evidence, version/hash và commit SHA thực, rồi cập nhật đồng bộ FE/API/worker. [Điều kiện chốt](ACCEPTANCE.md), [ownership](OWNERSHIP.md) và [Git workflow](GIT-WORKFLOW.md) vẫn được giữ.
