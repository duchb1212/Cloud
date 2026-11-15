# Điều kiện chốt hợp đồng và tích hợp

Tài liệu này giữ phần quy ước liên quan đến hợp đồng; các biên bản kết quả, bảng số lượng test và báo cáo JSON cũ đã dọn theo yêu cầu ngày 14/11/2026. Đây không phải biên bản nghiệm thu mới.

## Hợp đồng hiện tại

- Version 0.1.0-draft.1, DRAFT; không tự phát hành v1 hoặc đánh dấu APPROVED.
- Nguồn chuẩn: [decisions](../contracts/decisions.md), [OpenAPI](../contracts/openapi.yaml), [AsyncAPI](../contracts/asyncapi.yaml), [schemas/fixtures](../contracts/README.md).
- Owner xác nhận theo [approval policy](../contracts/approval-policy.json); snapshot ban đầu vẫn giữ nguyên byte/hash.
- [Validation còn dùng](CONTRACT-TESTING.md) kiểm cấu trúc, ví dụ, envelope, refs, offsets/tọa độ và compatibility. Thiếu approval hoặc môi trường phải ghi pending/blocked đúng thực tế.

## Khi chốt một phiên bản dùng chung

1. Ghi rõ các quyết định còn phụ thuộc, scope và owner; không coi phương án đề xuất là đã duyệt.
2. Pin version, bundle hash và commit SHA thực cho frontend, API và OCR worker.
3. Kiểm request/response và mapping raw OCR → public result trên producer/consumer thực; tách dữ liệu synthetic khỏi kết quả model thật.
4. Chỉ ghi integrated khi các thành phần thực sự chạy cùng nhau; build/schema pass không thay xác thực, phân quyền, database hoặc media/cloud.
5. Các phần chưa có môi trường AWS/Cognito/Chime/model/corpus phải ghi rõ chưa kiểm chứng, không tạo dữ liệu giả để chứng minh hoàn tất.

Local setup ở [LOCAL-SETUP](LOCAL-SETUP.md); phạm vi triển khai và phần còn thiếu ở [kế hoạch hoàn thành](TIEN-DO-VA-KE-HOACH-HOAN-THANH.md). Bộ regression/mô phỏng đã dọn không còn là yêu cầu có thể chạy lại bằng các script cũ.
