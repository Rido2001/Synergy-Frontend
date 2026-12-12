
import { PageHead } from "@/components/ui-kit";
import { MilestonesList } from "@/components/MilestonesList";


export default function MilestonesRoute() {
	return (
		<>
			<PageHead
				title="Milestones"
				subtitle={`Milestones across your active projects`}
			/>

			<div className="page-body">
				<MilestonesList 
					params={{ active: true }}
				/>
			</div>
		</>
	);
}
