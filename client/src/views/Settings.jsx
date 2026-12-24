// Settings screen: decides which cards the user sees. The server checks the same rules again.
import {
    ProfileSection,
    PasswordSection,
    StatementsSection,
    RenameSection,
    CategoriesSection,
    AccountsSection,
    CurrencySection,
    PeopleSection,
    HousesSection,
    AssociatesSection,
    SharedViewsSection,
    DeleteHouseSection,
} from "./settings/sections.jsx";
import GmailSection from "./settings/GmailSection.jsx";

export default function Settings({ ws }) {
    const { data, org } = ws;
    const isHouse = org?.type === "house";
    return (
        <>
            <ProfileSection ws={ws} />
            <PasswordSection />
            <StatementsSection />
            <GmailSection ws={ws} />
            {data.canManage && <RenameSection ws={ws} />}
            <CategoriesSection ws={ws} />
            <AccountsSection ws={ws} />
            <CurrencySection ws={ws} />
            {data.canManage && <PeopleSection ws={ws} />}
            {data.superOwner && <HousesSection ws={ws} />}
            {data.canManage && <AssociatesSection ws={ws} />}
            {data.superOwner && isHouse && <SharedViewsSection ws={ws} />}
            {data.superOwner && isHouse && <DeleteHouseSection ws={ws} />}
        </>
    );
}
