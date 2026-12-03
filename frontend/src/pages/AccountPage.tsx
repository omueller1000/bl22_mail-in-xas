import { Alert, Badge, Button, Group, Stack, Switch, Table, Title } from "@mantine/core";
import { notifications } from "@mantine/notifications";

import { useCancelEmailChange, useMe, useUpdateNotifications, useUpdateProfile } from "../api/auth";
import type { EmailNotifications, EmailNotificationsUpdate } from "../api/client";
import { hasRole, ROLE_LABELS } from "../auth/roles";
import { EmailCodeForm } from "../components/EmailCodeForm";
import { ProfileForm } from "../components/ProfileForm";

export function AccountPage() {
  const { data: me } = useMe();
  const update = useUpdateProfile();
  const user = me?.user;
  if (!user) return null; // RequireUser guarantees a user
  const { notifications: emails, ...profile } = user;

  return (
    <Stack>
      <Title order={2}>My Account</Title>
      <Table variant="vertical" withTableBorder maw={640}>
        <Table.Tbody>
          <Table.Tr>
            <Table.Th w={160}>Name</Table.Th>
            <Table.Td>{user.name}</Table.Td>
          </Table.Tr>
          <Table.Tr>
            <Table.Th>ORCID iD</Table.Th>
            <Table.Td>{user.orcid}</Table.Td>
          </Table.Tr>
          <Table.Tr>
            <Table.Th>Role</Table.Th>
            <Table.Td>
              <Group>
                <Badge variant="light">{ROLE_LABELS[user.role]}</Badge>
              </Group>
            </Table.Td>
          </Table.Tr>
          <Table.Tr>
            <Table.Th>Email</Table.Th>
            <Table.Td>
              <EmailSwitches settings={emails} staff={hasRole(user.role, "operator")} />
            </Table.Td>
          </Table.Tr>
        </Table.Tbody>
      </Table>
      {user.pending_email && <PendingEmail address={user.pending_email} />}
      <ProfileForm
        // Re-create the form after a save, so it shows exactly what the server stored. Not after
        // an email switch, which would throw away unsaved edits.
        key={JSON.stringify(profile)}
        initial={user}
        submitLabel="Save changes"
        submitting={update.isPending}
        error={update.error?.message}
        onSubmit={(profile) =>
          update.mutate(profile, {
            onSuccess: (saved) =>
              notifications.show({
                color: "green",
                message:
                  saved.pending_email && saved.pending_email !== user.pending_email
                    ? `Account saved. Confirm ${saved.pending_email} with the code we sent to it.`
                    : "Account saved",
              }),
          })
        }
      />
    </Stack>
  );
}

/** Automated emails on or off (§4.4); each switch saves immediately. */
function EmailSwitches({ settings, staff }: { settings: EmailNotifications; staff: boolean }) {
  const update = useUpdateNotifications();
  const save = (change: EmailNotificationsUpdate) =>
    update.mutate(change, {
      onSuccess: () => notifications.show({ color: "green", message: "Email setting saved" }),
      onError: (err) => notifications.show({ color: "red", message: err.message }),
    });
  return (
    <Stack gap="xs">
      <Switch
        label="Emails about my frames"
        description="Shipped, arrived, on hold, data ready"
        checked={settings.owner}
        disabled={update.isPending}
        onChange={(event) => save({ owner: event.currentTarget.checked })}
      />
      {staff && (
        <Switch
          label="Staff emails"
          description="New material requests, frames on hold, frames complete"
          checked={settings.staff}
          disabled={update.isPending}
          onChange={(event) => save({ staff: event.currentTarget.checked })}
        />
      )}
    </Stack>
  );
}

/** A requested new address: used once confirmed; until then the old one stays. */
function PendingEmail({ address }: { address: string }) {
  const cancel = useCancelEmailChange();
  return (
    <Alert color="yellow" title="Confirm your new email address" maw={640}>
      <Stack gap="sm">
        <EmailCodeForm email={address} />
        <Group>
          <Button
            variant="subtle"
            color="gray"
            size="xs"
            loading={cancel.isPending}
            onClick={() => cancel.mutate()}
          >
            Keep the current address
          </Button>
        </Group>
      </Stack>
    </Alert>
  );
}
