CREATE TYPE "InvitationDeliveryStatus" AS ENUM ('SENDING', 'EMAIL_ACCEPTED', 'LOCAL_SAVED', 'FAILED');

ALTER TABLE "EmployeeInvitation"
  ADD COLUMN "deliveryStatus" "InvitationDeliveryStatus";
